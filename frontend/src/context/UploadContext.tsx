import React, { createContext, useContext, useMemo, useState } from 'react'

export type UploadStatus = 'pending' | 'queued' | 'processing' | 'completed' | 'failed'

export type UploadItem = {
  id: number
  name: string
  fileId: string
  sizeBytes: number
  jobId: string | null
  status: UploadStatus
  output: string | null
  statusMessage: string | null
  createdAt: string
}

type AddUploadInput = {
  name: string
  fileId: string
  sizeBytes?: number
  jobId: string | null
  status: UploadStatus
}

type UploadContextValue = {
  uploads: UploadItem[]
  addUpload: (upload: AddUploadInput) => void
  updateUploadStatus: (jobId: string, status: UploadStatus, output?: string | null, statusMessage?: string | null) => void
}

const UploadContext = createContext<UploadContextValue | undefined>(undefined)

export function UploadProvider({ children }: { children: React.ReactNode }) {
  const [uploads, setUploads] = useState<UploadItem[]>([])

  const addUpload = (upload: AddUploadInput) => {
    setUploads((prev) => [{
      id: Date.now(),
      name: upload.name,
      fileId: upload.fileId,
      sizeBytes: upload.sizeBytes ?? 0,
      jobId: upload.jobId,
      status: upload.status,
      output: null,
      statusMessage: null,
      createdAt: new Date().toISOString(),
    }, ...prev])
  }

  const updateUploadStatus = (jobId: string, status: UploadStatus, output?: string | null, statusMessage?: string | null) => {
    setUploads((prev) => prev.map((item) => {
      if (item.jobId !== jobId) return item
      return {
        ...item,
        status,
        output: output !== undefined ? output : item.output,
        statusMessage: statusMessage !== undefined ? statusMessage : item.statusMessage,
      }
    }))
  }

  const value = useMemo(() => ({ uploads, addUpload, updateUploadStatus }), [uploads])

  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>
}

export function useUploads() {
  const context = useContext(UploadContext)
  if (!context) {
    throw new Error('useUploads must be used within UploadProvider')
  }

  return context
}
