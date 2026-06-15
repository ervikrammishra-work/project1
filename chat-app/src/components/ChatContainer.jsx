import React ,{ useRef ,useEffect, useState}from 'react'
import assets, { messagesDummyData } from '../assets/assets'
import { formatMessasgeTime } from '../Lib/Utils'

const ChatContainer = ({selectedUser , setSelectedUser}) => {
  const [messages, setMessages] = useState(messagesDummyData);
  const scrollEnd = useRef()

  useEffect(() => {
    scrollEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  return selectedUser ?  (
    <div className='h-full overflow-scroll backdrop-blur-lg relative'>
      {/* ------------Chat Header---------- */}
      <div className='flex items-center gap-3 py-3 mx-4 border-stone-500 border-b'>
        <img src={assets.profile_martin} alt='Profile' className='w-8  rounded-full' />
        <p className='flex-1 text-lg text-white flex items-center gap-1 '>
          Martin Johnson
          <span className='w-2 h-2 rounded-full bg-green-500'></span>
          </p>
          <img onClick={() => setSelectedUser(null)} src={assets.arrow_icon} alt='Arrow' className='md:hidden max-w-7' />
          <img src={assets.help_icon} alt='Help' className='max-w-5 max-md:hidden ' />
      </div>
      {/* ------------Chat Area---------- */}
      <div className='flex flex-col h-[calc(100%-120px)] overflow-y-scroll p-3 pb-6'>
        {messagesDummyData.map((message, index) => (
          <div key={index} className={`flex items-end gap-1 justify-end ${message.senderId !== '680f50e4f10f3cd28382ecf9' && 'flex-row-reverse'}`}>
            {message.image ? (
              <img src={message.image} alt='Message' className='max-w-[230px] rounded-lg border border-gray-700 overflow-hidden mb-8' />
            ) : (
              <p className={`p-2 max-w-[200px] rounded-lg ${message.senderId === '680f50e4f10f3cd28382ecf9' ? 'rounded-br-none' : 'rounded-bl-none'} bg-gray-700 text-white md:text-sm font-light mb-8 break-all bg-violet-500/30`}>
                {message.text}
              </p>
            )}
            <div>
              <img
                src={message.senderId === '680f50e4f10f3cd28382ecf9' ? assets.avatar_icon : assets.profile_martin}
                alt='Profile'
                className='w-6 rounded-full'
              />
              <p className='text-gray-400 text-xs'>{formatMessasgeTime(message.createdAt)}</p>
            </div>
          </div>
        ))}
        <div ref={scrollEnd}></div>
         <div>
          </div> 
        {/* ---------Bottom Area-------------------*/ }
        <div className='absolute bottom-0 left-0 right-0 items-center gap-3 p-3'>
          <div className='flex-1 flex items-center gap-2 bg-gray-700/30 rounded-lg px-3 '>
            <input type='text' placeholder='Send a msg' className='flex-1 p-2 border-none outline-none placeholder-gray-400 rounded-lg text-sm text-white' />
            <input type='file'  id='image' accept='image/jpeg, image/png' hidden />
            <label htmlFor='image'>
              <img src={assets.gallery_icon} alt='Gallery' className='w-5 mr-2 cursor-pointer' />
            </label>
            <img src={assets.send_button} alt='Send' className='w-7 cursor-pointer' />
          </div>
          
        </div>
      </div>
    </div>
  ) : (
    <div className='h-full flex flex-col items-center justify-center gap-2 text-gray-400 bg-white/10 max-md:hidden'>
      <img src={assets.logo_icon} alt='Empty Chat' className='max-w-16' />
      <p className='text-white text-lg font-medium'>Chat anytime, anywhere</p>
    </div>
  )
}

export default ChatContainer