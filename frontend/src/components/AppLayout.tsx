import React from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import TopNavigation from './TopNavigation'

export default function AppLayout() {
  return (
    <div className="bg-fixed bg-no-repeat bg-linear-mobile xl:block xl:bg-[#000]">
      <div className="flex flex-col xl:grid xl:grid-cols-15 xl:h-screen">
        <Sidebar />
        <Outlet />
        <TopNavigation />
      </div>
    </div>
  )
}
