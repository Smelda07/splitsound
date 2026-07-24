import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { UploadStatus, useUploads } from '../context/UploadContext'

const API_BASE_URL = 'http://localhost:8000'
const ACCEPTED_AUDIO_TYPES = ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/x-m4a', 'audio/aac']
const ACCEPTED_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.mp4', '.aac']
const MAX_FILE_SIZE = 100 * 1024 * 1024

type ProcessStatusResponse = {
  job_id: string
  file_id: string
  status: UploadStatus
  output?: string | null
  status_message?: string | null
}

type UploadSuccessPayload = {
  filename: string
  fileId: string
  sizeBytes: number
  jobId: string | null
  status: UploadStatus
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function validateAudioFile(file: File) {
  const extension = file.name.toLowerCase().slice(file.name.lastIndexOf('.'))
  const isValidType = ACCEPTED_AUDIO_TYPES.includes(file.type) || ACCEPTED_EXTENSIONS.includes(extension)
  const isValidSize = file.size <= MAX_FILE_SIZE

  if (!isValidType) {
    return 'Unsupported file type. Please choose MP3, WAV, OGG, FLAC, M4A, AAC, or MP4.'
  }

  if (!isValidSize) {
    return 'File is too large. Please choose a file smaller than 100 MB.'
  }

  return ''
}

function ModalUpload({
  open,
  onClose,
  selectedFile,
  setSelectedFile,
  error,
  setError,
  isUploading,
  setIsUploading,
  uploadMessage,
  setUploadMessage,
  onUploadSuccess,
}: {
  open: boolean
  onClose: () => void
  selectedFile: File | null
  setSelectedFile: (file: File | null) => void
  error: string
  setError: (value: string) => void
  isUploading: boolean
  setIsUploading: (value: boolean) => void
  uploadMessage: string
  setUploadMessage: (value: string) => void
  onUploadSuccess: (payload: UploadSuccessPayload) => void
}) {
  if (!open) return null

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null

    if (!file) {
      setSelectedFile(null)
      setError('Please choose an audio file.')
      return
    }

    const validationError = validateAudioFile(file)
    if (validationError) {
      setSelectedFile(null)
      setError(validationError)
      return
    }

    setSelectedFile(file)
    setError('')
  }

  const handleUpload = async () => {
    if (!selectedFile) {
      setError('Please choose an audio file before uploading.')
      return
    }

    setIsUploading(true)
    setError('')
    setUploadMessage('')

    const formData = new FormData()
    formData.append('file', selectedFile)

    try {
      const response = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        body: formData,
      })

      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Upload failed')

      const fileId: string = data.file_id ?? data.filename

      const processResponse = await fetch(`${API_BASE_URL}/process/${encodeURIComponent(fileId)}`, {
        method: 'POST',
      })
      const processData = await processResponse.json()
      if (!processResponse.ok) throw new Error(processData.detail || 'Failed to start processing')

      setUploadMessage(`Processing started: ${data.filename}`)
      onUploadSuccess({
        filename: data.filename,
        fileId,
        sizeBytes: typeof data.size === 'number' ? data.size : selectedFile.size,
        jobId: processData.job_id ?? null,
        status: processData.status ?? 'queued',
      })
      setSelectedFile(null)
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Upload failed')
    } finally {
      setIsUploading(false)
    }
  }

  return (
    <div className="modal fixed inset-0 z-50 flex items-start justify-center" onClick={onClose}>
      <div className="modal-content mt-16 xl:mt-[5%] w-[80%] xl:w-[40%] mx-auto" onClick={(e) => e.stopPropagation()}>
        <div className="upload-music-modal bg-[#1F1F1F]">
          <div className="ml-auto">
            <button className="close pr-4" onClick={onClose}>&times;</button>
          </div>
          <div className="flex flex-col items-center justify-center w-[100%] h-[220px] xl:h-[310px] px-4">
            <img src="/images/Icons/href/upload-icon-white.svg" className="w-9 xl:w-12 -mt-12 xl:mt-[-7%]" alt="Upload" />
            <label className="upload-music-modal2 bg-[#C40099] w-[60%] sm:w-[45%] xl:w-[31%] h-9 xl:h-10 rounded-[6px] xl:rounded-md mt-[3.4%] flex items-center justify-center cursor-pointer">
              <span className="font-medium open-sans text-xs text-white xl:text-sm">CHOOSE FILE</span>
              <input type="file" accept={ACCEPTED_AUDIO_TYPES.join(',') + ',' + ACCEPTED_EXTENSIONS.join(',')} className="hidden" onChange={handleFileChange} />
            </label>
            <p className="roboto text-sm font-regular text-[#A2A2A2] mt-[3%] mx-[7%] text-center xl:text-xl">Upload your audio file and process it into notation</p>
            <p className="roboto text-[11px] xl:text-sm text-[#8E8E8E] mt-2">Accepted formats: MP3, WAV, OGG, FLAC, M4A, AAC, MP4</p>
            {selectedFile ? (
              <div className="mt-3 w-full rounded-md border border-[#3A3A3A] bg-[#232323] px-3 py-2 text-center">
                <p className="open-sans text-xs xl:text-sm text-white">{selectedFile.name}</p>
                <p className="open-sans text-[11px] xl:text-sm text-[#A2A2A2]">{formatFileSize(selectedFile.size)}</p>
              </div>
            ) : null}
            <button onClick={handleUpload} disabled={isUploading || !selectedFile} className="mt-3 h-9 w-full rounded-md bg-[#C40099] px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60">
              {isUploading ? 'Uploading...' : 'Upload to Splitsound'}
            </button>
            {error ? <p className="mt-2 text-center text-xs text-[#FF7E7E]">{error}</p> : null}
            {uploadMessage ? <p className="mt-2 text-center text-xs text-[#8FE39D]">{uploadMessage}</p> : null}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function MainLibraryContent() {
  const navigate = useNavigate()
  const { uploads, addUpload, updateUploadStatus } = useUploads()
  const [uploadOpen, setUploadOpen] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [uploadMessage, setUploadMessage] = useState('')
  const [progressByJobId, setProgressByJobId] = useState<Record<string, number>>({})
  const progressStartTimesRef = React.useRef<Record<string, number>>({})

  const closeUploadModal = () => {
    setUploadOpen(false)
    setSelectedFile(null)
    setUploadError('')
    setIsUploading(false)
    setUploadMessage('')
  }

  const handleUploadSuccess = ({ filename, fileId, sizeBytes, jobId, status }: UploadSuccessPayload) => {
    addUpload({
      name: filename,
      fileId,
      sizeBytes,
      jobId,
      status,
    })
    closeUploadModal()
  }

  useEffect(() => {
    const activeJobs = uploads.filter((item) => item.jobId && item.status !== 'completed' && item.status !== 'failed')
    if (activeJobs.length === 0) return

    const intervalId = window.setInterval(async () => {
      await Promise.all(activeJobs.map(async (item) => {
        if (!item.jobId) return

        try {
          const response = await fetch(`${API_BASE_URL}/process/status/${encodeURIComponent(item.jobId)}`)
          if (!response.ok) return

          const payload = await response.json() as ProcessStatusResponse
          updateUploadStatus(item.jobId, payload.status, payload.output ?? null, payload.status_message ?? null)
        } catch {
          // Keep current status on transient polling errors.
        }
      }))
    }, 3000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [uploads, updateUploadStatus])

  useEffect(() => {
    const activeJobIds = new Set(uploads.flatMap((item) => (item.jobId && item.status !== 'completed' && item.status !== 'failed') ? [item.jobId] : []))

    setProgressByJobId((previous) => {
      const next: Record<string, number> = {}

      uploads.forEach((item) => {
        if (!item.jobId) return

        if (item.status === 'queued') {
          next[item.jobId] = previous[item.jobId] !== undefined ? Math.min(previous[item.jobId], 18) : 14
          return
        }

        if (item.status === 'processing') {
          progressStartTimesRef.current[item.jobId] ??= Date.now()
          next[item.jobId] = previous[item.jobId] !== undefined ? previous[item.jobId] : 5
        }
      })

      return next
    })

    if (activeJobIds.size === 0) {
      return
    }

    const startedAtByJobId = new Map<string, number>()

    uploads.forEach((item) => {
      if (!item.jobId || item.status !== 'processing') return
      startedAtByJobId.set(item.jobId, Date.now())
    })

    const intervalId = window.setInterval(() => {
      setProgressByJobId((previous) => {
        const next = { ...previous }
        const now = Date.now()

        uploads.forEach((item) => {
          if (!item.jobId) return

          if (item.status === 'queued') {
            next[item.jobId] = next[item.jobId] !== undefined ? Math.min(next[item.jobId], 18) : 14
            return
          }

          if (item.status === 'processing') {
            const startedAt = progressStartTimesRef.current[item.jobId] ?? startedAtByJobId.get(item.jobId) ?? now
            const elapsed = now - startedAt
            const estimated = Math.min(95, Math.max(6, (elapsed / 90000) * 90))
            next[item.jobId] = Math.max(next[item.jobId] ?? 0, estimated)
          }

          if (item.status === 'completed' || item.status === 'failed') {
            delete next[item.jobId]
            delete progressStartTimesRef.current[item.jobId]
          }
        })

        return next
      })
    }, 1000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [uploads])

  const statusBadgeClass: Record<UploadStatus, string> = {
    pending: 'bg-[#4B3A00] text-[#F3C75A]',
    queued: 'bg-[#4B3A00] text-[#F3C75A]',
    processing: 'bg-[#17364A] text-[#78D0FF]',
    completed: 'bg-[#123B26] text-[#8FE39D]',
    failed: 'bg-[#4A1717] text-[#FF9F9F]',
  }

  const statusLabel: Record<UploadStatus, string> = {
    pending: 'Pending',
    queued: 'Queued',
    processing: 'Processing',
    completed: 'Completed',
    failed: 'Failed',
  }

  const inProgressUploads = uploads.filter((item) => item.status !== 'completed')
  const completedUploads = uploads.filter((item) => item.status === 'completed')

  const getProgressLabel = (status: UploadStatus, value: number) => {
    if (status === 'queued') return 'Queued'
    if (status === 'processing') {
      if (value >= 95) return 'Preparing final notation'
      return 'Estimating progress'
    }
    return 'Done'
  }

  return (
    <div className="xl:bg-[#0F0F0F] xl:col-span-9 order-2 xl:order-none">
      <div className="px-6 py-8 xl:px-10 xl:py-10">
        <div className="flex items-center gap-3">
          <h1 className="roboto text-xl xl:text-2xl font-bold text-white">Music Library</h1>
          <button onClick={() => setUploadOpen(true)} className="button-pink-7 rounded-[11px] xl:rounded-[14px] flex items-center h-8 w-[128px] xl:h-10 xl:w-[160px]">
            <img src="/images/Icons/href/upload-music.svg" className="w-[20px] xl:w-[14%] ml-[7%]" alt="Upload" />
            <p className="text-white font-regular open-sans text-xs xl:font-semibold xl:text-sm ml-[7%]">Upload music</p>
          </button>
        </div>

        <section className="mt-6 rounded-lg border border-[#2D2D2D] bg-[#171717] p-4 xl:p-5">
          <div className="flex items-center justify-between">
            <p className="open-sans text-sm xl:text-base font-medium text-white">Processed Files</p>
            <span className="open-sans text-xs text-[#979797]">{uploads.length}</span>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            {uploads.length === 0 ? (
              <p className="open-sans text-sm text-[#979797]">No files yet. Upload audio to start transcription.</p>
            ) : (
              <>
                <div className="mb-1">
                  <p className="open-sans text-xs font-semibold uppercase tracking-wide text-[#8E8E8E]">In Progress</p>
                </div>

                {inProgressUploads.length === 0 ? (
                  <p className="open-sans text-xs text-[#6F6F6F]">No active jobs.</p>
                ) : inProgressUploads.map((item) => (
                  <div key={item.id} className="w-full rounded-md border border-[#2D2D2D] bg-[#121212] px-3 py-3 text-left">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="open-sans truncate text-sm font-medium text-white">{item.name}</p>
                        <p className="open-sans mt-1 text-[11px] text-[#8E8E8E]">File ID: {item.fileId}</p>
                        {item.status === 'failed' && item.statusMessage ? (
                          <p className="open-sans mt-1 text-[11px] text-[#FF9F9F]">{item.statusMessage}</p>
                        ) : null}
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass[item.status]}`}>
                          {statusLabel[item.status]}
                        </span>
                      </div>
                    </div>

                    {item.jobId && (item.status === 'queued' || item.status === 'processing') ? (() => {
                      const progress = progressByJobId[item.jobId] ?? (item.status === 'queued' ? 14 : 6)
                      const isCapped = item.status === 'processing' && progress >= 95

                      return (
                        <div className="mt-3">
                          <div className="flex items-center justify-between gap-3">
                            <p className="open-sans text-[11px] text-[#8E8E8E]">{getProgressLabel(item.status, progress)}</p>
                            <p className="open-sans text-[11px] text-[#8E8E8E]">{Math.round(progress)}%</p>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1E1E1E]">
                            <div
                              className={`h-full rounded-full transition-all duration-1000 ease-out ${
                                item.status === 'queued'
                                  ? 'bg-[#F3C75A] opacity-70 animate-pulse'
                                  : isCapped
                                    ? 'bg-[#78D0FF] opacity-80 animate-pulse'
                                    : 'bg-gradient-to-r from-[#78D0FF] to-[#A6E3FF]'
                              }`}
                              style={{ width: `${Math.min(progress, item.status === 'queued' ? 18 : 95)}%` }}
                            />
                          </div>
                        </div>
                      )
                    })() : null}
                  </div>
                ))}

                <div className="mt-4 mb-1">
                  <p className="open-sans text-xs font-semibold uppercase tracking-wide text-[#8E8E8E]">Completed</p>
                </div>

                {completedUploads.length === 0 ? (
                  <p className="open-sans text-xs text-[#6F6F6F]">No completed notation yet.</p>
                ) : completedUploads.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!item.jobId) return
                      navigate(`/stave/${item.jobId}`)
                    }}
                    className="w-full rounded-md border border-[#2D2D2D] bg-[#121212] px-3 py-3 text-left transition hover:border-[#4C4C4C] hover:bg-[#1B1B1B]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="open-sans truncate text-sm font-medium text-white">{item.name}</p>
                        <p className="open-sans mt-1 text-[11px] text-[#8E8E8E]">File ID: {item.fileId}</p>
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass[item.status]}`}>
                          {statusLabel[item.status]}
                        </span>
                        <span className="open-sans text-[10px] text-[#78D0FF]">Open Stave</span>
                      </div>
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>
        </section>
      </div>

      <ModalUpload
        open={uploadOpen}
        onClose={closeUploadModal}
        selectedFile={selectedFile}
        setSelectedFile={setSelectedFile}
        error={uploadError}
        setError={setUploadError}
        isUploading={isUploading}
        setIsUploading={setIsUploading}
        uploadMessage={uploadMessage}
        setUploadMessage={setUploadMessage}
        onUploadSuccess={handleUploadSuccess}
      />
    </div>
  )
}
