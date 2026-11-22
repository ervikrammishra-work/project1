import React ,{useContext} from 'react'
import bgImage from "./assets/bgImage.svg";
import { Navigate, Route,Routes, useLocation } from 'react-router-dom'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import ProfilePage from './pages/ProfilePage'
import InvitationAcceptPage from './pages/InvitationAcceptPage.jsx'
import {Toaster} from 'react-hot-toast'
import { AuthContext } from './context/Authcontext.jsx'

const App = () => {
  const {authUser, authLoading} = useContext(AuthContext);
  const location = useLocation();
  
  return (
    <div
      className="bg-contain"
      style={{ backgroundImage: `url(${bgImage})` }}
    >
      <Toaster/>
      <Routes>
        <Route path="/" element={ authUser ? <HomePage /> : authLoading ? null : <Navigate to="/login" state={{ from: location.pathname }} replace /> } />
        <Route path="/login" element={ authUser ? <Navigate to={location.state?.from ?? "/"} replace /> : <LoginPage /> } />
        <Route path="/profile" element={ authUser ? <ProfilePage /> : <Navigate to="/login" /> } />
        <Route path="/invitations/:token" element={<InvitationAcceptPage />} />
      </Routes>
    </div>
  )
}

export default App