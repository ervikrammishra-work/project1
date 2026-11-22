import React ,{useState} from 'react'
import Sidebar from '../components/Sidebar'
import ChatContainer from '../components/ChatContainer'
import RightSidebar from '../components/RightSidebar'
import { useContext } from 'react'
import { useLocation } from 'react-router-dom'
import { ChatContext } from '../context/ChatContext.jsx'
import SessionChat from '../components/SessionChat.jsx'
import NotificationCenter from '../components/NotificationCenter.jsx'

const HomePage = () => {
  const {selectedUser} = useContext(ChatContext) ;
  const location = useLocation();
  const [activeView, setActiveView] = useState(location.state?.sessionId ? 'sessions' : 'direct');

  return (
    <div className='flex h-screen w-full flex-col gap-3 p-3 sm:px-[15%] sm:py-[3%]'>
      <nav className='flex shrink-0 gap-2' aria-label='Chat type'>
        <button
          type='button'
          onClick={() => setActiveView('direct')}
          className={`rounded-lg px-4 py-2 text-sm ${activeView === 'direct' ? 'bg-violet-600 text-white' : 'bg-gray-800/80 text-gray-300'}`}
        >
          Direct messages
        </button>
        <button
          type='button'
          onClick={() => setActiveView('sessions')}
          className={`rounded-lg px-4 py-2 text-sm ${activeView === 'sessions' ? 'bg-violet-600 text-white' : 'bg-gray-800/80 text-gray-300'}`}
        >
          Sessions
        </button>
        <div className="ml-auto">
          <NotificationCenter onInvitationAccepted={() => setActiveView('sessions')} />
        </div>
      </nav>
      <div className='min-h-0 flex-1'>
        {activeView === 'sessions' ? (
          <SessionChat
            key={location.state?.sessionId ?? "session-view"}
            initialSessionId={location.state?.sessionId ?? ""}
          />
        ) : (
          <div className={`backdrop-blur-xl border-2 border-gray-600 rounded-2xl overflow-hidden h-full grid-cols-1 relative grid ${selectedUser ? 'md:grid-cols-[1fr_1.5fr_1fr] xl:grid-cols-[1fr_2fr_1fr]' : 'md:grid-cols-[1fr_2fr]'}`}>
            <Sidebar />
            <ChatContainer />
            <RightSidebar />
          </div>
        )}
      </div>
    </div>
  )
}

export default HomePage