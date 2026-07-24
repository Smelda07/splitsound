import json
import os
import time
import asyncio
import logging
import shutil
import subprocess
import traceback
from pathlib import Path
from typing import Any

import aiosqlite
from redis import Redis
from redis.exceptions import RedisError

QUEUE_KEY = os.getenv("PROCESS_QUEUE_KEY", "splitsound:jobs")
REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
REDIS_PORT = int(os.getenv("REDIS_PORT", "6379"))
REDIS_DB = int(os.getenv("REDIS_DB", "0"))
REDIS_URL = os.getenv("REDIS_URL")

# Keep BRPOP blocking by default to avoid needless reconnect/noise loops.
QUEUE_POP_TIMEOUT = int(os.getenv("QUEUE_POP_TIMEOUT", "0"))
REDIS_SOCKET_CONNECT_TIMEOUT = float(os.getenv("REDIS_SOCKET_CONNECT_TIMEOUT", "5"))
REDIS_SOCKET_TIMEOUT = os.getenv("REDIS_SOCKET_TIMEOUT")
REDIS_HEALTH_CHECK_INTERVAL = int(os.getenv("REDIS_HEALTH_CHECK_INTERVAL", "30"))
REDIS_SOCKET_KEEPALIVE = os.getenv("REDIS_SOCKET_KEEPALIVE", "1") == "1"

ROOT_DIR = Path(__file__).resolve().parents[1]
DB_PATH = ROOT_DIR / "backend" / "app" / "splitsound.db"
PROCESSED_DIR = ROOT_DIR / "backend" / "app" / "processed"
STEM_NAMES = ("vocals", "drums", "bass", "other")
STEM_MUSICXML_NAMES = {
    "vocals": "vocals.musicxml",
    "drums": "drums.musicxml",
    "bass": "bass.musicxml",
    "other": "guitar.musicxml",
}
PREVIEW_MUSICXML_NAME = "full_track.musicxml"
PREVIEW_MIDI_NAME = "full_track.mid"

# Cesty k izolovaným prostředím
BASIC_PITCH_BIN = Path(os.getenv("BASIC_PITCH_BIN", str(ROOT_DIR / "bp_env" / "bin" / "basic-pitch")))
DEMUCS_PYTHON = Path("/mnt/c/xampp/htdocs/splitsound/demucs_env/bin/python3")

PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [worker] %(message)s")
logger = logging.getLogger("splitsound.worker")


async def init_db() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS jobs (
                file_id TEXT NOT NULL,
                job_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                output_path TEXT,
                error_log TEXT
            )
            """
        )

        cursor = await db.execute("PRAGMA table_info(jobs)")
        columns = [row[1] for row in await cursor.fetchall()]
        await cursor.close()
        if "error_log" not in columns:
            await db.execute("ALTER TABLE jobs ADD COLUMN error_log TEXT")

        await db.commit()


async def update_job(
    job_id: str,
    status: str,
    output_path: str | None = None,
    error_log: str | None = None,
) -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "UPDATE jobs SET status = ?, output_path = ?, error_log = ? WHERE job_id = ?",
            (status, output_path, error_log, job_id),
        )
        await db.commit()


async def mark_job_failed(job_id: str, message: str, exc: Exception | None = None) -> None:
    trace = traceback.format_exc() if exc is not None else ""
    error_log = f"{message}\n\nTraceback:\n{trace}" if trace and trace != "NoneType: None\n" else message

    try:
        await update_job(job_id, "failed", None, error_log)
    except Exception as update_exc:
        logger.exception("CRITICAL: failed to persist failed status for job %s: %s", job_id, update_exc)


def write_processing_manifest(job_dir: Path, payload: dict[str, Any]) -> None:
    manifest_path = job_dir / "manifest.json"
    manifest_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _relative_output_path(path: Path) -> str:
    return str(path.resolve().relative_to(PROCESSED_DIR.resolve()))


def _write_minimal_musicxml(output_path: Path, title: str) -> None:
    output_path.write_text(
        """<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"no\"?>
<!DOCTYPE score-partwise PUBLIC \"-//Recordare//DTD MusicXML 3.1 Partwise//EN\" \"http://www.musicxml.org/dtds/partwise.dtd\">
<score-partwise version=\"3.1\">
    <work>
        <work-title>{title}</work-title>
    </work>
    <part-list>
        <score-part id=\"P1\">
            <part-name>Music</part-name>
        </score-part>
    </part-list>
    <part id=\"P1\">
        <measure number=\"1\">
            <attributes>
                <divisions>1</divisions>
                <key>
                    <fifths>0</fifths>
                </key>
                <time>
                    <beats>4</beats>
                    <beat-type>4</beat-type>
                </time>
                <clef>
                    <sign>G</sign>
                    <line>2</line>
                </clef>
            </attributes>
            <note>
                <rest/>
                <duration>4</duration>
                <type>whole</type>
            </note>
        </measure>
    </part>
</score-partwise>
""".format(title=title),
        encoding="utf-8",
    )


def separate_stems_demucs(input_audio: Path, output_dir: Path) -> dict[str, str]:
    output_dir.mkdir(parents=True, exist_ok=True)

    def full_track_fallback() -> dict[str, str]:
        fallback = output_dir / "full_track.wav"
        shutil.copyfile(input_audio, fallback)
        return {"full_track": str(fallback.relative_to(output_dir.parent))}

    if not DEMUCS_PYTHON.exists():
        logger.warning("Demucs env python not found at %s. Using fallback.", DEMUCS_PYTHON)
        return full_track_fallback()

    demucs_out = output_dir / "demucs_raw"
    demucs_out.mkdir(parents=True, exist_ok=True)
    
    command = [
        str(DEMUCS_PYTHON),
        "-m", "demucs.separate",
        "-o", str(demucs_out),
        str(input_audio),
    ]

    logger.info("Spouštím Demucs separaci pro: %s", input_audio.name)
    result = subprocess.run(command, capture_output=True, text=True)
    
    if result.returncode != 0:
        logger.warning("Demucs failed, using full-track fallback stem. stderr=%s", result.stderr.strip())
        return full_track_fallback()

    wav_files = list(demucs_out.rglob("*.wav"))
    stem_map: dict[str, str] = {}

    for stem_name in STEM_NAMES:
        matches = [p for p in wav_files if p.name.lower() == f"{stem_name}.wav"]
        if not matches:
            continue
        target = output_dir / f"{stem_name}.wav"
        shutil.copyfile(matches[0], target)
        stem_map[stem_name] = str(target.relative_to(output_dir.parent))

    try:
        shutil.rmtree(demucs_out)
    except Exception as e:
        logger.warning("Nepodařilo se smazat dočasnou složku Demucsu: %s", e)

    if not stem_map:
        return full_track_fallback()

    return stem_map


def transcribe_notes_basic_pitch(input_audio: Path, output_dir: Path, job_id: str) -> Path | None:
    logger.info("[%s] basic-pitch: starting note transcription for %s", job_id, input_audio.name)

    if not BASIC_PITCH_BIN.exists():
        raise RuntimeError("Basic Pitch CLI not found.")

    output_dir.mkdir(parents=True, exist_ok=True)

    command = [
        str(BASIC_PITCH_BIN),
        str(output_dir),
        str(input_audio),
    ]

    try:
        result = subprocess.run(command, capture_output=True, text=True)

        if result.returncode != 0:
            raise RuntimeError(f"Basic Pitch CLI failed (code={result.returncode})")

        candidates = [
            output_dir / f"{input_audio.stem}.mid",
            output_dir / f"{input_audio.stem}_basic_pitch.mid",
            output_dir / f"{input_audio.stem}.midi",
            output_dir / f"{input_audio.stem}_basic_pitch.midi",
        ]

        midi_path = next((path for path in candidates if path.exists() and path.stat().st_size > 0), None)

        if midi_path is None:
            all_midi = sorted(output_dir.glob("*.mid"), key=lambda path: path.stat().st_mtime, reverse=True)
            if all_midi:
                midi_path = all_midi[0]

        if midi_path is None or not midi_path.exists() or midi_path.stat().st_size == 0:
            raise RuntimeError("Basic Pitch completed but did not produce a MIDI file.")

        logger.info("[%s] basic-pitch: MIDI generated at %s", job_id, midi_path)
        return midi_path
    except Exception as exc:
        logger.exception("Basic Pitch failed for %s", input_audio.name)
        raise RuntimeError(f"Basic Pitch failed: {exc}") from exc


def midi_to_musicxml(midi_path: Path, output_dir: Path) -> Path:
    musicxml_path = output_dir / f"{midi_path.stem}.musicxml"
    logger.info("Converting MIDI to MusicXML: %s", midi_path)

    try:
        from music21 import converter
        score = converter.parse(str(midi_path))
        score.write("musicxml", fp=str(musicxml_path))
        if not musicxml_path.exists() or musicxml_path.stat().st_size == 0:
            raise RuntimeError("music21 produced empty MusicXML output")
        return musicxml_path
    except Exception as exc:
        logger.warning("MusicXML conversion failed for %s: %s", midi_path.name, exc)
        _write_minimal_musicxml(musicxml_path, midi_path.stem)
        return musicxml_path


async def process_audio_job(job: dict[str, Any]) -> None:
    job_id = job["job_id"]
    file_path = Path(job["path"])

    try:
        logger.info("[%s] pipeline start for file=%s", job_id, file_path)
        await update_job(job_id, "processing", None, None)

        job_dir = PROCESSED_DIR / job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        stems_dir = job_dir / "stems"

        # KROK 1: Separace stop přes Demucs
        logger.info("[%s] KROK 1/3: Demucs separace stop", job_id)
        stem_map = await asyncio.to_thread(separate_stems_demucs, file_path, stems_dir)

        stems_manifest = {}
        generated_xml_paths = {}

        # KROK 2 & 3: Generování not pro každou čistou stopu
        logger.info("[%s] KROK 2/3 a 3/3: Generování not pro izolované stopy", job_id)
        for stem_name, rel_path in stem_map.items():
            if stem_name == "full_track" and len(stem_map) > 1:
                continue

            stem_audio_path = job_dir / rel_path
            logger.info("[%s] Zpracovávám stopu: %s", job_id, stem_name)
            
            try:
                midi_path = await asyncio.to_thread(transcribe_notes_basic_pitch, stem_audio_path, job_dir, f"{job_id}_{stem_name}")
                if midi_path:
                    musicxml_path = await asyncio.to_thread(midi_to_musicxml, midi_path, job_dir)
                    target_name = STEM_MUSICXML_NAMES.get(stem_name, f"{stem_name}.musicxml")
                    target_xml_path = job_dir / target_name
                    
                    if musicxml_path != target_xml_path:
                        shutil.move(str(musicxml_path), str(target_xml_path))
                        
                    stems_manifest[stem_name] = target_name
                    generated_xml_paths[stem_name] = target_xml_path
            except Exception as e:
                logger.error("[%s] Selhalo zpracování stopy %s: %s", job_id, stem_name, e)

        # Vybereme ten nejlepší notový zápis, který se pošle na frontend (přednost má kytara a zpěv před bicími)
        primary_xml_path = None
        for pref in ["other", "vocals", "bass", "drums", "full_track"]:
            if pref in generated_xml_paths:
                primary_xml_path = generated_xml_paths[pref]
                break

        if not primary_xml_path:
            primary_xml_path = job_dir / PREVIEW_MUSICXML_NAME
            _write_minimal_musicxml(primary_xml_path, f"Job {job_id}")

        write_processing_manifest(
            job_dir,
            {
                "job_id": job_id,
                "status": "completed",
                "preview": {
                    "musicxml": primary_xml_path.name
                },
                "stems": stems_manifest,
            },
        )

        output_path = _relative_output_path(primary_xml_path)
        await update_job(job_id, "completed", output_path, None)
        logger.info("[%s] pipeline plně dokončena, hlavní noty poslány na frontend: %s", job_id, primary_xml_path.name)

    except Exception as exc:
        error_message = f"Worker pipeline failed for job {job_id}: {exc}"
        logger.exception(error_message)
        await mark_job_failed(job_id, error_message, exc)


def run_worker() -> None:
    asyncio.run(init_db())
    redis_conn: Redis | None = None
    waiting_logged = False

    if REDIS_URL:
        logger.info("Worker Redis target=%s queue=%s", REDIS_URL, QUEUE_KEY)
    else:
        logger.info("Worker Redis target=redis://%s:%s/%s queue=%s", REDIS_HOST, REDIS_PORT, REDIS_DB, QUEUE_KEY)

    while True:
        try:
            if redis_conn is None:
                socket_timeout = None if REDIS_SOCKET_TIMEOUT is None else float(REDIS_SOCKET_TIMEOUT)
                redis_conn = (
                    Redis.from_url(
                        REDIS_URL,
                        decode_responses=True,
                        socket_connect_timeout=REDIS_SOCKET_CONNECT_TIMEOUT,
                        socket_timeout=socket_timeout,
                        socket_keepalive=REDIS_SOCKET_KEEPALIVE,
                        health_check_interval=REDIS_HEALTH_CHECK_INTERVAL,
                        retry_on_timeout=True,
                    )
                    if REDIS_URL
                    else Redis(
                        host=REDIS_HOST,
                        port=REDIS_PORT,
                        db=REDIS_DB,
                        decode_responses=True,
                        socket_connect_timeout=REDIS_SOCKET_CONNECT_TIMEOUT,
                        socket_timeout=socket_timeout,
                        socket_keepalive=REDIS_SOCKET_KEEPALIVE,
                        health_check_interval=REDIS_HEALTH_CHECK_INTERVAL,
                        retry_on_timeout=True,
                    )
                )
                redis_conn.ping()
                logger.info("Redis connection established")
                waiting_logged = False

            if not waiting_logged:
                logger.info("Waiting for next job on queue %s", QUEUE_KEY)
                waiting_logged = True

            message = redis_conn.brpop(QUEUE_KEY, timeout=QUEUE_POP_TIMEOUT)
            if not message:
                continue

            _, raw_payload = message
            waiting_logged = False
            job = json.loads(raw_payload)
            logger.info("Dequeued job_id=%s file_id=%s", job.get("job_id"), job.get("file_id"))
            asyncio.run(process_audio_job(job))
        except RedisError as exc:
            logger.error("Redis error: %s", exc)
            redis_conn = None
            time.sleep(2)
        except Exception as exc:
            logger.exception("Worker job failed but loop continues: %s", exc)


if __name__ == "__main__":
    run_worker()