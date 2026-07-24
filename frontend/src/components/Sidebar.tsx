import React from 'react'
import { NavLink } from 'react-router-dom'

export default function Sidebar() {
  const linkClass = 'xl:flex xl:items-center pt-6'

  return (
    <div className="xl:shrink-0 xl:bg-[#0B0B0B] xl:relative xl:order-none xl:col-span-2 bg-[#150211] fixed bottom-0 left-1/2 transform -translate-x-1/2 w-full order-last">
      <div className="logo-main">
        <img src="/images/Logo/splitsound.svg" className="hidden xl:block w-[75%] mt-[12%]" alt="Logo" />
      </div>
      <div className="menu">
        <div>
          <ul className="flex items-center justify-center gap-[15%] my-6 xl:my-0 xl:block">
            <li>
              <NavLink to="/" className={`${linkClass} pt-7`}>
                <span className="xl:pl-[20%]">
                  <img src="/images/Icons/navigation/home.svg" alt="Home" className="square:w-[63%] w-7 mx-auto xl:mx-0 xl:w-[68%] 4xl:w-[82%]" />
                </span>
                <span className="roboto text-sm square:text-base square:pl-[1px] md:font-medium xl:font-normal xl:text-lg md:pl-[8%] xl:pl-[5%] 4xl:text-2xl 4xl:pl-[20px]">Home</span>
              </NavLink>
            </li>

            <li>
              <NavLink to="/stave" className={linkClass}>
                <span className="xl:pl-[20%]">
                  <img src="/images/Icons/navigation/stave.svg" alt="stave-icon" className="stave-icon square:w-[63%] w-7 xl:w-[68%] 4xl:w-[82%] mx-auto xl:mx-0" />
                </span>
                <span className="roboto text-sm square:text-base square:pl-[1px] md:font-medium xl:font-normal xl:text-lg md:pl-[8%] xl:pl-[5%] 4xl:text-2xl 4xl:pl-[20px]">Stave</span>
              </NavLink>
            </li>

            <li>
              <NavLink to="/library" className={linkClass}>
                <span className="xl:pl-[20%]">
                  <img src="/images/Icons/navigation/library.svg" alt="library-icon" className="library-icon square:w-[63%] w-7 xl:w-[68%] 4xl:w-[82%] mx-auto xl:mx-0" />
                </span>
                <span className="roboto text-sm square:text-base square:pl-[1px] md:font-medium xl:font-normal xl:text-lg md:pl-[8%] xl:pl-[5%] 4xl:text-2xl 4xl:pl-[20px]">Library</span>
              </NavLink>
            </li>
          </ul>
        </div>
        <div className="xl:mt-14">
          <hr className="menu-line" />
        </div>
      </div>
    </div>
  )
}
