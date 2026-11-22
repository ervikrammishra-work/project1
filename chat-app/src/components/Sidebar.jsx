import React, { useContext, useEffect, useState } from 'react'
import assets from '../assets/assets'
import { useNavigate } from 'react-router-dom'
import { AuthContext } from '../context/Authcontext.jsx'
import { ChatContext } from '../context/ChatContext.jsx'


const Sidebar = () => {

  const {getUsers, users, selectedUser, setSelectedUser, unseenMessages, setUnseenMessages} = useContext(ChatContext)
  const {logout, onlineUsers} = useContext(AuthContext)

  const [input, setInput] = useState('')

  const filteredUsers = input
    ? users.filter((user) => (user.fullname || user.fullName || '').toLowerCase().includes(input.toLowerCase()))
    : users

  useEffect(() => {
    getUsers();
  }, [onlineUsers]);
  

  const navigate = useNavigate()
  return (
    <div className={`bg-[#8185B2]/10 p-5 rounded-r-xl h-full overflow-y-scroll text-white ${` selectedUser ? "max-md:hidden " : "" `}`}>
      <div className='pb-5'>
        <div className='flex items-center justify-between '>
          <img src={assets.logo} alt='logo' className='max-w-40' />
          <div className='relative py-2 group '>
            <img src={assets.menu_icon} alt='Menu' className='max-h-5 cursor-pointer' />
            <div className='absolute top-full right-0 z-20 w-32 p-5 rounded-md bg-[#282142] hidden group-hover:block text-gray-100 border-gray-600'>
              <p onClick={() => navigate('/profile')} className='cursor-pointer text-sm'>Edit Profile</p>
            <hr className='border-gray-600 my-2 border-t' />
            <p onClick={()=>logout()} className='cursor-pointer text-sm'>Logout</p>
            </div>
          </div>
        </div>
        <div className='flex items-center rounded-full gap-2 px-4 py-3 mt-5 bg-[#282142]/50'>
          <img src={assets.search_icon} alt='Search' className='w-3' />
          <input onChange={(e) => setInput(e.target.value)} type='text' placeholder='Search User..' className='bg-transparent border-none outline-none text-white text-xs placeholder-[#c8c8c8] flex-1' />
        </div>
      </div>
    <div className='flex flex-col'>
      {filteredUsers.map((user, index) => (
        <div
          className={`relative flex items-center gap-2 p-2 pl-4 rounded cursor-pointer max-sm:text-sm ${selectedUser?._id === user._id && 'bg-[#8185B2]/1.1'}`}
          key={index}
          onClick={() => {setSelectedUser(user); setUnseenMessages((prev)=> ({ ...prev, [user._id]: 0 }))  }}
        >
          <img
            src={user?.profilePic || assets.avatar_icon}
            alt=''
            className='w-7 h-7 rounded-full object-cover'
          />
          <div className="flex flex-col flex-1 min-w-0">
            <p className='text-sm font-medium truncate'>{user.fullname || user.fullName}</p>
            {onlineUsers.includes(user._id)
              ? <span className='text-green-400 text-xs'>{'Online'}</span>
              : <span className='text-red-500 text-xs'>{'Offline'}</span>
            }
          </div>
          {unseenMessages?.[user._id] > 0 && (
            <p className='absolute top-4 right-4 text-xs h-5 w-5 flex justify-center items-center rounded-full bg-violet-500/50'>
              {unseenMessages[user._id]}
            </p>
          )}
        </div>
      ))}
    </div>
    </div>
  )
}

export default Sidebar