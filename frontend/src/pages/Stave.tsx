import React, { useEffect, useMemo, useRef, useState } from 'react'
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { useParams } from 'react-router-dom'

const API_BASE_URL = 'http://localhost:8000'
const DEFAULT_STEM = 'other'

type JobStatus = 'pending' | 'queued' | 'processing' | 'completed' | 'failed' | string

type StemName = 'vocals' | 'drums' | 'bass' | 'other' | 'full_track'

type ProcessStatusResponse = {
  job_id: string
  file_id: string
  status: JobStatus
  output?: string | null
  status_message?: string | null
}

type ProcessResultResponse = {
  job_id: string
  file_id: string
  output: string
  musicxml: string
  stems?: Partial<Record<Exclude<StemName, 'full_track'>, string>> | null
}

type StemOption = {
  key: StemName
  label: string
}

const STEM_OPTIONS: StemOption[] = [
  { key: 'other', label: 'Guitar/Piano' },
  { key: 'vocals', label: 'Vocals' },
  { key: 'bass', label: 'Bass' },
  { key: 'drums', label: 'Drums' },
]

type ViewState = 'idle' | 'checking' | 'processing' | 'failed' | 'completed'

async function fetchProcessStatus(jobId: string): Promise<ProcessStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/process/status/${encodeURIComponent(jobId)}`)
  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.detail || 'Failed to load processing status')
  }

  return data as ProcessStatusResponse
}

async function fetchProcessResult(jobId: string): Promise<ProcessResultResponse> {
  const response = await fetch(`${API_BASE_URL}/process/result/${encodeURIComponent(jobId)}`)
  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.detail || 'MusicXML result is not available')
  }

  return data as ProcessResultResponse
}

export default function Stave() {
  const { jobId } = useParams<{ jobId: string }>()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null)

  const [viewState, setViewState] = useState<ViewState>('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [fileId, setFileId] = useState('')
  const [outputName, setOutputName] = useState('')
  const [musicXml, setMusicXml] = useState('')
  const [stemFiles, setStemFiles] = useState<Partial<Record<StemName, string>>>({})
  const [selectedStem, setSelectedStem] = useState<StemName>(DEFAULT_STEM)
  const [isStemLoading, setIsStemLoading] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const [showRawError, setShowRawError] = useState(false)
  const [copiedRawError, setCopiedRawError] = useState(false)

  const retryJob = async () => {
    if (!jobId) return

    setIsRetrying(true)
    setErrorMessage('')

    try {
      const response = await fetch(`${API_BASE_URL}/process/retry/${encodeURIComponent(jobId)}`, {
        method: 'POST',
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Retry failed')
      }

      setViewState('checking')
      setStatusMessage(data.status_message ?? 'Retry queued. Waiting for worker...')
      setRetryNonce((prev) => prev + 1)
    } catch (error) {
      setViewState('failed')
      setErrorMessage(error instanceof Error ? error.message : 'Retry failed')
    } finally {
      setIsRetrying(false)
    }
  }

  const copyRawError = async () => {
    const rawValue = errorMessage || 'Processing failed.'

    try {
      await navigator.clipboard.writeText(rawValue)
      setCopiedRawError(true)
      window.setTimeout(() => setCopiedRawError(false), 1500)
    } catch {
      setCopiedRawError(false)
    }
  }

  const selectedStemLabel = useMemo(() => {
    const option = STEM_OPTIONS.find((item) => item.key === selectedStem)
    return option?.label ?? 'Preview'
  }, [selectedStem])

  useEffect(() => {
    const rerender = () => {
      if (!osmdRef.current) return
      osmdRef.current.render()
    }

    window.addEventListener('resize', rerender)
    return () => window.removeEventListener('resize', rerender)
  }, [])

  useEffect(() => {
    setErrorMessage('')
    setStatusMessage('')
    setFileId('')
    setOutputName('')
    setMusicXml('')
    setStemFiles({})
    setSelectedStem(DEFAULT_STEM)
    setIsStemLoading(false)
    setShowRawError(false)
    setCopiedRawError(false)

    if (containerRef.current) {
      containerRef.current.innerHTML = ''
    }
    osmdRef.current = null

    if (!jobId) {
      setViewState('idle')
      return
    }

    let cancelled = false
    let intervalId: number | undefined

    const hydrateCompletedJob = async () => {
      const result = await fetchProcessResult(jobId)
      if (cancelled) return

      setFileId(result.file_id)
      setOutputName(result.output)
      setMusicXml(result.musicxml)
      setStemFiles((result.stems ?? {}) as Partial<Record<StemName, string>>)
      setViewState('completed')
    }

    const refreshStatus = async () => {
      try {
        const status = await fetchProcessStatus(jobId)
        if (cancelled) return

        setFileId(status.file_id)
        setOutputName(status.output ?? '')
        setStatusMessage(status.status_message ?? '')

        if (status.status === 'failed') {
          setViewState('failed')
          setErrorMessage(status.status_message || 'Processing failed.')
          if (intervalId !== undefined) {
            window.clearInterval(intervalId)
          }
          return
        }

        if (status.status === 'completed') {
          await hydrateCompletedJob()
          if (intervalId !== undefined) {
            window.clearInterval(intervalId)
          }
          return
        }

        setViewState('processing')
      } catch (error) {
        if (!cancelled) {
          setViewState('failed')
          setErrorMessage(error instanceof Error ? error.message : 'Unable to load processing status.')
          if (intervalId !== undefined) {
            window.clearInterval(intervalId)
          }
        }
      }
    }

    setViewState('checking')
    void refreshStatus()
    intervalId = window.setInterval(() => {
      void refreshStatus()
    }, 3000)

    return () => {
      cancelled = true
      if (intervalId !== undefined) {
        window.clearInterval(intervalId)
      }
    }
  }, [jobId, retryNonce])

  useEffect(() => {
    if (viewState !== 'completed') {
      return
    }

    if (selectedStem === 'full_track') {
      return
    }

    if (stemFiles[selectedStem]) {
      return
    }

    setSelectedStem(DEFAULT_STEM)
  }, [selectedStem, stemFiles, viewState])

  useEffect(() => {
    if (viewState !== 'completed' || !jobId || !containerRef.current) {
      return
    }

    let cancelled = false

    const renderNotation = async () => {
      try {
        const osmd = new OpenSheetMusicDisplay(containerRef.current as HTMLElement, {
          autoResize: true,
          drawTitle: false,
          backend: 'svg',
        })

        await osmd.load(musicXml)
        if (cancelled || !containerRef.current) return

        const width = containerRef.current.clientWidth
        osmd.Zoom = width < 900 ? 0.8 : 1
        osmd.render()
        osmdRef.current = osmd
      } catch (error) {
        if (!cancelled) {
          setViewState('failed')
          setErrorMessage(error instanceof Error ? error.message : 'Failed to render notation.')
        }
      }
    }

    containerRef.current.innerHTML = ''
    void renderNotation()

    return () => {
      cancelled = true
    }
  }, [jobId, musicXml, viewState])

  useEffect(() => {
    if (viewState !== 'completed' || !jobId) {
      return
    }

    if (selectedStem === 'full_track') {
      setIsStemLoading(false)
      return
    }

    let cancelled = false

    const loadStemXml = async () => {
      try {
        const stemPath = stemFiles[selectedStem]
        if (!stemPath) {
          setIsStemLoading(false)
          return
        }

        setIsStemLoading(true)

        const response = await fetch(
          `${API_BASE_URL}/process/result/${encodeURIComponent(jobId)}/${encodeURIComponent(stemPath)}`,
        )
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}))
          throw new Error(payload.detail || `Failed to load stem XML for ${selectedStem}`)
        }

        const xml = await response.text()
        if (!cancelled) {
          setMusicXml(xml)
        }
      } catch {
        if (!cancelled) {
          setViewState('failed')
          setErrorMessage(`Failed to load stem XML for ${selectedStem}.`)
        }
      } finally {
        if (!cancelled) {
          setIsStemLoading(false)
        }
      }
    }

    void loadStemXml()

    return () => {
      cancelled = true
    }
  }, [jobId, selectedStem, stemFiles, viewState])

  const statusPillClass = useMemo(() => {
    if (viewState === 'completed') return 'bg-[#123B26] text-[#8FE39D]'
    if (viewState === 'failed') return 'bg-[#4A1717] text-[#FF9F9F]'
    return 'bg-[#17364A] text-[#78D0FF]'
  }, [viewState])

  const statusLabel = useMemo(() => {
    if (viewState === 'completed') return 'Completed'
    if (viewState === 'failed') return 'Failed'
    if (viewState === 'checking') return 'Checking'
    if (viewState === 'processing') return 'Processing'
    return 'Waiting for Job'
  }, [viewState])

  return (
    <main className="xl:bg-[#0F0F0F] xl:col-span-9 order-2 xl:order-none">
      <div className="px-6 py-8 xl:px-10 xl:py-10">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="roboto text-xl xl:text-2xl font-bold text-white">Stave</h1>
          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${statusPillClass}`}>{statusLabel}</span>
          {jobId ? <p className="open-sans text-[11px] text-[#8E8E8E]">Job: {jobId}</p> : null}
        </div>
        <p className="open-sans mt-2 text-sm text-[#A6A6A6]">Generated notation preview for your processed audio.</p>

        {!jobId ? (
          <div className="mt-6 rounded-lg border border-[#2D2D2D] bg-[#171717] p-5 xl:p-6">
            <p className="open-sans text-sm text-[#B6B6B6]">Select a completed file in Library to open its notation.</p>
          </div>
        ) : (
          <div className="mt-6 rounded-lg border border-[#2D2D2D] bg-[#171717] p-4 xl:p-5">
            <div className="rounded-md border border-[#2B2B2B] bg-[#121212] px-3 py-2 xl:px-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <p className="open-sans text-xs text-[#9A9A9A]">Job ID:</p>
                <p className="open-sans text-xs text-white break-all">{jobId}</p>
                {fileId ? <p className="open-sans text-xs text-[#AFAFAF]">File: {fileId}</p> : null}
              </div>
            </div>

            {(viewState === 'checking' || viewState === 'processing') ? (
              <div className="mt-5 rounded-md border border-[#2A3E4A] bg-[#10212C] p-4 xl:p-5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#0A151D]">
                  <div className="h-full w-1/3 animate-pulse rounded-full bg-[#78D0FF]" />
                </div>
                <p className="open-sans mt-3 text-sm text-[#9EDCFF]">Processing audio and preparing notation...</p>
                {statusMessage ? <p className="open-sans mt-1 text-xs text-[#8ABED9]">{statusMessage}</p> : null}
              </div>
            ) : null}

            {viewState === 'failed' ? (
              <div className="mt-5 rounded-md border border-[#4A1717] bg-[#2A1515] p-4 xl:p-5">
                <p className="open-sans text-xs font-semibold uppercase tracking-wide text-[#FFB4B4]">Processing failed</p>
                <p className="open-sans mt-2 text-sm text-[#FFB4B4] whitespace-pre-wrap break-words">{errorMessage || 'Processing failed.'}</p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={retryJob}
                    disabled={isRetrying || !jobId}
                    className="inline-flex h-9 items-center rounded-md border border-[#5B3A3A] bg-[#3A1F1F] px-3 text-xs font-semibold text-[#FFD0D0] transition hover:bg-[#4A2525] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isRetrying ? 'Retrying...' : 'Retry Job'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowRawError((prev) => !prev)}
                    className="inline-flex h-9 items-center rounded-md border border-[#5A4A4A] bg-[#322626] px-3 text-xs font-semibold text-[#F0D8D8] transition hover:bg-[#3D2D2D]"
                  >
                    {showRawError ? 'Hide Raw error_log' : 'Show Raw error_log'}
                  </button>

                  <button
                    type="button"
                    onClick={copyRawError}
                    className="inline-flex h-9 items-center rounded-md border border-[#5A4A4A] bg-[#322626] px-3 text-xs font-semibold text-[#F0D8D8] transition hover:bg-[#3D2D2D]"
                  >
                    {copiedRawError ? 'Copied' : 'Copy error_log'}
                  </button>
                </div>

                {showRawError ? (
                  <div className="mt-3 rounded-md border border-[#5A2A2A] bg-[#1A1111] p-3">
                    <p className="open-sans text-[11px] font-semibold uppercase tracking-wide text-[#DDAAAA]">Raw error_log</p>
                    <pre className="open-sans mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-[#F3CFCF]">{errorMessage || 'Processing failed.'}</pre>
                  </div>
                ) : null}
              </div>
            ) : null}

            {viewState === 'completed' ? (
              <div className="mt-5">
                {outputName ? (
                  <p className="open-sans mb-3 text-xs text-[#AFAFAF]">Output: {outputName}</p>
                ) : null}
                <div className="mb-3 flex flex-wrap gap-2 rounded-md border border-[#2B2B2B] bg-[#121212] p-2">
                  {STEM_OPTIONS.map((option) => {
                    const isActive = selectedStem === option.key
                    const isAvailable = Boolean(option.key === 'other' || stemFiles[option.key])

                    return (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => setSelectedStem(option.key)}
                        disabled={!isAvailable}
                        className={`inline-flex h-9 items-center rounded-md px-3 text-xs font-semibold transition ${
                          isActive
                            ? 'bg-[#78D0FF] text-[#07131B]'
                            : 'border border-[#3A3A3A] bg-[#1A1A1A] text-[#D6D6D6] hover:bg-[#242424]'
                        } ${!isAvailable ? 'cursor-not-allowed opacity-40' : ''}`}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
                <p className="open-sans mb-2 text-[11px] text-[#8E8E8E]">Showing: {selectedStemLabel}</p>
                {isStemLoading ? (
                  <div className="mb-3 rounded-md border border-[#2A3E4A] bg-[#10212C] px-3 py-2">
                    <p className="open-sans text-xs text-[#9EDCFF]">Loading {selectedStemLabel.toLowerCase()} notation...</p>
                  </div>
                ) : null}
                <div className="rounded-md border border-[#3A3A3A] bg-[#131313] p-3 xl:p-4">
                  <div className="rounded border border-[#2B2B2B] bg-[#0D0D0D] p-2 xl:p-3">
                    <div ref={containerRef} className="w-full overflow-x-auto rounded bg-white p-3" />
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </main>
  )
}
