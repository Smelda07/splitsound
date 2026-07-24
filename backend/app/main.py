from pathlib import Path
import asyncio
import aiosqlite
import importlib.util
import json
import os
import shutil
import threading
import time
import uuid
from typing import Any
import boto3
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, UploadFile, File, Query
from fastapi import HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from redis import Redis
from redis.exceptions import RedisError

UPLOAD_DIR = Path(__file__).resolve().parent / "uploads"
PROCESSED_DIR = Path(__file__).resolve().parent / "processed"
DB_PATH = Path(__file__).resolve().parent / "splitsound.db"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
REDIS_PORT = int(os.getenv("REDIS_PORT", "6379"))
REDIS_DB = int(os.getenv("REDIS_DB", "0"))
REDIS_URL = os.getenv("REDIS_URL")
QUEUE_KEY = os.getenv("PROCESS_QUEUE_KEY", "splitsound:jobs")
S3_BUCKET = os.getenv("S3_BUCKET")
S3_PREFIX = os.getenv("S3_PREFIX", "uploads")


def _build_s3_client():
    if not S3_BUCKET:
        return None

    region = os.getenv("AWS_REGION")
    endpoint_url = os.getenv("S3_ENDPOINT_URL")
    return boto3.client("s3", region_name=region, endpoint_url=endpoint_url)


def _upload_to_s3(local_path: Path) -> str | None:
    if not S3_BUCKET:
        return None

    client = _build_s3_client()
    if client is None:
        return None

    s3_key = f"{S3_PREFIX.rstrip('/')}/{local_path.name}"
    try:
        client.upload_file(str(local_path), S3_BUCKET, s3_key)
        return s3_key
    except (BotoCoreError, ClientError):
        return None

async def _init_db() -> None:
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

        # Schema migration for existing databases created before error_log column existed.
        cursor = await db.execute("PRAGMA table_info(jobs)")
        columns = [row[1] for row in await cursor.fetchall()]
        await cursor.close()
        if "error_log" not in columns:
            await db.execute("ALTER TABLE jobs ADD COLUMN error_log TEXT")

        await db.commit()


async def _insert_job(
    file_id: str,
    job_id: str,
    status: str,
    output_path: str | None = None,
    error_log: str | None = None,
) -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "INSERT INTO jobs(file_id, job_id, status, output_path, error_log) VALUES (?, ?, ?, ?, ?)",
            (file_id, job_id, status, output_path, error_log),
        )
        await db.commit()


async def _update_job(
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


async def _get_job(job_id: str) -> dict[str, str | None] | None:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            "SELECT file_id, job_id, status, output_path, error_log FROM jobs WHERE job_id = ?",
            (job_id,),
        )
        row = await cursor.fetchone()
        await cursor.close()

    if not row:
        return None

    return {
        "file_id": row["file_id"],
        "job_id": row["job_id"],
        "status": row["status"],
        "output_path": row["output_path"],
        "error_log": row["error_log"],
    }


def _safe_upload_file(file_id: str) -> Path:
    safe_name = Path(file_id).name
    target = UPLOAD_DIR / safe_name
    if not target.exists():
        raise HTTPException(status_code=404, detail="Uploaded file not found")
    return target


def _enqueue_redis_job(job_payload: dict[str, Any]) -> bool:
    try:
        redis_conn = (
            Redis.from_url(REDIS_URL, decode_responses=True)
            if REDIS_URL
            else Redis(host=REDIS_HOST, port=REDIS_PORT, db=REDIS_DB, decode_responses=True)
        )
        redis_conn.ping()
        redis_conn.lpush(QUEUE_KEY, json.dumps(job_payload))
        return True
    except RedisError:
        return False


def _run_local_processing(job_id: str, file_path: Path) -> None:
    try:
        asyncio.run(_update_job(job_id, "processing", None, None))

        # Placeholder processing work until model pipeline is wired.
        time.sleep(2)
        output_path = PROCESSED_DIR / f"{file_path.stem}.musicxml"
        output_path.write_text("<score-partwise version=\"3.1\"></score-partwise>\n", encoding="utf-8")

        asyncio.run(_update_job(job_id, "completed", output_path.name, None))
    except Exception as exc:  # noqa: BLE001
        asyncio.run(_update_job(job_id, "failed", None, f"Background processing failed: {exc}"))

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root():
    return {"status": "ok"}


@app.get("/health/capabilities")
async def get_capabilities():
    demucs_available = shutil.which("demucs") is not None
    whisper_available = shutil.which("whisper") is not None
    basic_pitch_available = importlib.util.find_spec("basic_pitch") is not None
    music21_available = importlib.util.find_spec("music21") is not None

    return JSONResponse({
        "demucs": demucs_available,
        "whisper": whisper_available,
        "basic_pitch": basic_pitch_available,
        "music21": music21_available,
        "mode": "active" if all([demucs_available, whisper_available, basic_pitch_available, music21_available]) else "fallback",
    })


@app.on_event("startup")
async def startup_event():
    await _init_db()


@app.post("/upload")
async def upload_audio(file: UploadFile = File(...)):
    content = await file.read()
    target_path = UPLOAD_DIR / file.filename
    counter = 1

    while target_path.exists():
        suffix = target_path.suffix
        target_path = UPLOAD_DIR / f"{target_path.stem}-{counter}{suffix}"
        counter += 1

    with target_path.open("wb") as handle:
        handle.write(content)

    s3_key = _upload_to_s3(target_path)

    return JSONResponse({
        "filename": target_path.name,
        "file_id": target_path.name,
        "size": target_path.stat().st_size,
        "path": str(target_path),
        "storage": "s3" if s3_key else "local",
        "s3_key": s3_key,
    })


@app.post("/process/{file_id}")
async def process_audio(file_id: str):
    file_path = _safe_upload_file(file_id)
    job_id = str(uuid.uuid4())
    job_payload = {
        "job_id": job_id,
        "file_id": file_path.name,
        "path": str(file_path),
    }

    await _insert_job(file_path.name, job_id, "queued", None)

    if _enqueue_redis_job(job_payload):
        return JSONResponse({
            "job_id": job_id,
            "file_id": file_path.name,
            "status": "queued",
            "engine": "redis-worker",
            "output": None,
        })

    threading.Thread(target=_run_local_processing, args=(job_id, file_path), daemon=True).start()
    return JSONResponse({
        "job_id": job_id,
        "file_id": file_path.name,
        "status": "queued",
        "engine": "background-thread",
        "output": None,
    })


@app.post("/process/retry/{job_id}")
async def retry_process_job(job_id: str, force: bool = Query(default=False)):
    job = await _get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    current_status = job["status"]
    if not force and current_status != "failed":
        raise HTTPException(status_code=400, detail="Only failed jobs can be retried. Use force=true to override.")

    if force and current_status in {"queued", "pending", "processing"}:
        raise HTTPException(status_code=409, detail="Job is already in progress and cannot be force-retried")

    file_id = job["file_id"]
    if not file_id:
        raise HTTPException(status_code=400, detail="Job is missing file reference")

    file_path = _safe_upload_file(file_id)

    # If force-retrying a completed job, remove stale output artifact so a fresh one is generated.
    if force and current_status == "completed" and job.get("output_path"):
        stale_output = PROCESSED_DIR / Path(job["output_path"]).name
        if stale_output.exists():
            stale_output.unlink()

    job_payload = {
        "job_id": job_id,
        "file_id": file_id,
        "path": str(file_path),
    }

    if not _enqueue_redis_job(job_payload):
        raise HTTPException(status_code=503, detail="Retry queue unavailable")

    await _update_job(job_id, "pending", None, None)

    return JSONResponse({
        "job_id": job_id,
        "file_id": file_id,
        "status": "pending",
        "status_message": None,
        "forced": force,
    })


@app.get("/process/status/{job_id}")
async def get_process_status(job_id: str):
    job = await _get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    return JSONResponse({
        "job_id": job["job_id"],
        "file_id": job["file_id"],
        "status": job["status"],
        "output": job["output_path"],
        "status_message": job["error_log"],
    })


@app.get("/process/result/{job_id}")
async def get_process_result(job_id: str):
    job = await _get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if job["status"] != "completed":
        raise HTTPException(status_code=409, detail="Job is not completed yet")

    output = job["output_path"]
    if not output:
        raise HTTPException(status_code=404, detail="Output path missing")

    output_file = PROCESSED_DIR / output
    if not output_file.exists():
        raise HTTPException(status_code=404, detail="Generated notation file not found")

    # NOVÉ: Backend se podívá, jestli worker vytvořil manifest.json s izolovanými stopami
    manifest_path = PROCESSED_DIR / job_id / "manifest.json"
    stems = {}
    if manifest_path.exists():
        try:
            manifest_data = json.loads(manifest_path.read_text(encoding="utf-8"))
            stems = manifest_data.get("stems", {})
        except Exception:
            pass

    return JSONResponse({
        "job_id": job["job_id"],
        "file_id": job["file_id"],
        "output": output,
        "musicxml": output_file.read_text(encoding="utf-8"),
        "stems": stems, # Posíláme seznam dostupných nástrojů na frontend!
    })

@app.get("/process/result/{job_id}/{filename}")
async def get_stem_file(job_id: str, filename: str):
    # Bezpečnostní pojistka proti hackerským pokusům o čtení systémových souborů
    if ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")

    file_path = PROCESSED_DIR / job_id / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Stem file not found")

    return FileResponse(
        file_path, 
        media_type="application/vnd.recordare.musicxml+xml",
        filename=filename
    )