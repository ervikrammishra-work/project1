import React from 'react'
import { imagesDummyData } from '../assets/assets'

export const RightSidebar = ({selectedUser}) => {
  return selectedUser && (
    <div className={`text-white w-full relative overflow-y-scroll bg-[8182B2]/10 ${selectedUser ? "max-md-hidden" : ""}`}>
      <div className='pt-12 flex flex-col items-center gap-2 mx-auto text-xs font-light'>
        <img src={selectedUser?.profilePic || assets.avatar_icon} alt='Profile' className='w-20 aspect-[1/1] rounded-full ' />
        <h1 className=' px-10 text-xl font-medium mx-auto flex items-center gap-2'>
          <p className='w-2 h-2 rounded-full bg-green-500'></p>
          {selectedUser.fullName}
          </h1>
          <p className='px-10 mx-auto'>{selectedUser.bio}</p>
      </div>
      <hr className='border-gray-700 my-1' />
      <div className='px-5 text-xs'>
        <p>Media</p>
        <div className='mt-2 max-h-[200px] overflow-y-scroll grid grid-cols-2  gap-4 opacity-80'>
          {imagesDummyData.map((url, index) => (
            <div key={index} onClick={() => window.open(url)} className='cursor-pointer rounded-lg'>
              <img src={url} className='h-full rounded-md' />

            </div>

            ))}
        </div>
      </div>

      <button className='absolute bottom-5 left-1/2 transform -translate-x-1/2 bg-gradient-to-r from-purple-500 to-blue-500 text-white text-sm px-20 py-2 rounded-full cursor-pointer'>LogOut</button>

    </div>
  )
}
export default RightSidebar
