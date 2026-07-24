import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './components/AppLayout'
import { UploadProvider } from './context/UploadContext'
import Home from './pages/Home'
import Library from './pages/Library'
import Stave from './pages/Stave'

export default function App() {
  return (
    <UploadProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/stave" element={<Stave />} />
            <Route path="/stave/:jobId" element={<Stave />} />
            <Route path="/library" element={<Library />} />
          </Route>
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </BrowserRouter>
    </UploadProvider>
  )
}
