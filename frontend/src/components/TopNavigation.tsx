import React, { useState, useRef, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useUploads } from '../context/UploadContext'

const MAX_STORAGE_BYTES = 50 * 1024 * 1024

function formatStorageSize(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  }

  return `${Math.max(0, bytes / (1024 * 1024)).toFixed(0)} MB`
}

export default function TopNavigation() {
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const { uploads } = useUploads()

  const usedBytes = uploads.reduce((total, item) => total + (item.sizeBytes ?? 0), 0)
  const usedPercent = Math.min(100, (usedBytes / MAX_STORAGE_BYTES) * 100)
  const freeBytes = Math.max(0, MAX_STORAGE_BYTES - usedBytes)
  const weekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000)
  const uploadedThisWeek = uploads.filter((item) => new Date(item.createdAt).getTime() >= weekAgo).length

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setDropdownOpen(false)
      }
    }
    window.addEventListener('click', handleClick)
    return () => window.removeEventListener('click', handleClick)
  }, [])

  return (
    <div className="md:shrink-0 xl:bg-[#0B0B0B] xl:col-span-4 order-1 xl:order-none">
      <div className="upper-right-bar flex items-center pt-8 px-6 xl:pt-0 xl:px-0 xl:mt-[9%] xl:mx-[7%]">
        <div className="dropdown hidden xl:block" ref={dropdownRef}>
          <button onClick={() => setDropdownOpen(!dropdownOpen)} className="dropbtn profile-button flex items-center square:w-32 square:h-9 xl:w-36 xl:h-10">
            <img src="/images/templates/klarisa.svg" className="w-[25%] xl:ml-[2px] inline-block pointer-events-none" alt="profile-icon" />
            <span className="open-sans font-semibold text-white square:text-base xl:text-lg xl:ml-[8%] inline-block pointer-events-none">Klarisa</span>
          </button>
          {dropdownOpen && (
            <div id="myDropdown" className="dropdown-content">
              <Link to="/library">
                <div className="flex items-center gap-x-2">
                  <img src="/images/Icons/href/my-profile.svg" className="w-5" alt="Profile" />
                  <div className="grow text-left">
                    <p className="open-sans font-semibold text-base text-[#9F9F9F]">My profile</p>
                  </div>
                </div>
              </Link>
              <div className="mx-[12%]">
                <hr className="profile-line" />
              </div>
              <Link to="/library">
                <div className="flex items-center gap-x-2">
                  <img src="/images/Icons/href/settings-profile.svg" className="w-6" alt="Profile" />
                  <div className="grow text-left -ml-[3.4px]">
                    <p className="open-sans font-semibold text-base text-[#9F9F9F]">Settings</p>
                  </div>
                </div>
              </Link>
              <div className="mx-[12%]">
                <hr className="profile-line" />
              </div>
              <Link to="/">
                <div className="flex items-center gap-x-2">
                  <img src="/images/Icons/href/logout.svg" className="w-5" alt="Profile" />
                  <div className="grow text-left">
                    <p className="open-sans font-semibold text-base text-[#DA6AC2]">Logout</p>
                  </div>
                </div>
              </Link>
            </div>
          )}
        </div>

        <div className="xl:hidden block">
          <img src="/images/templates/klarisa.svg" className="w-9 sm:mx-[8%]" alt="Your Profile Icon" />
        </div>
        <div className="flex justify-end ml-auto items-center">
          <Link to="/library" className="square:w-[30px] w-[20%] md:w-7 xl:block xl:w-8">
            <img src="/images/Icons/href/notification-icon.svg" className="notification xl:mr-[2px] xl:ml-auto" alt="notification-icon" />
          </Link>
          <Link to="/stave" className="square:w-[29px] w-[20%] md:w-7 xl:block xl:w-[30px]">
            <img src="/images/Icons/href/premium-icon-yellow.svg" className="premium xl:mr-[2px] xl:ml-auto" alt="premium-icon" />
          </Link>
          <Link to="/library" className="square:w-[30px] w-[20%] md:w-7 xl:block xl:w-8">
            <img src="/images/Icons/href/settings-icon.svg" className="settings square:mr-6 xl:mr-5 xl:ml-auto" alt="settings-icon" />
          </Link>
        </div>
      </div>

      <div className="hidden xl:block xl:mt-[8%] xl:mx-[9%]">
        <h3 className="roboto font-medium text-lg text-white">Your storage</h3>
        <div className="flex xl:mt-[3%] items-center">
          <p className="open-sans font-normal text-sm text-white">Free space</p>
          <div className="ml-auto">
            <div className="w-32">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#212121]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#78D0FF] to-[#B9EBFF] transition-all duration-500"
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
            </div>
            <div className="mt-1">
              <p className="open-sans font-normal text-xs text-[#979797] ml-auto text-right">
                {formatStorageSize(freeBytes)} free
              </p>
              <p className="open-sans font-normal text-[11px] text-[#6F6F6F] ml-auto text-right">
                Used {Math.round(usedPercent)}% of {formatStorageSize(MAX_STORAGE_BYTES)}
              </p>
            </div>
          </div>
        </div>
        <div className="flex mt-[3%]">
          <p className="open-sans font-normal text-sm text-white">Songs count</p>
          <p className="open-sans font-normal text-sm text-[#979797] ml-auto">{uploads.length}</p>
        </div>
        <div className="flex mt-[3%]">
          <p className="open-sans font-normal text-sm text-white">This week</p>
          <p className="open-sans font-normal text-sm text-[#979797] ml-auto">{uploadedThisWeek} uploaded songs</p>
        </div>
      </div>
    </div>
  )
}