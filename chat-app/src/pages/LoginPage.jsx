import React, { useState } from 'react'
import assets from '../assets/assets'
import { useContext } from 'react'
import { AuthContext } from '../context/Authcontext.jsx'


const LoginPage = () => {

  const [currState, setCurrState] = useState('Sign Up')
  const [currFullname, setCurrFullname] = useState('')
  const [currEmail, setCurrEmail] = useState('')
  const [currPassword, setCurrPassword] = useState('')
  const [currBio, setCurrBio] = useState('')
  const [showBio, setShowBio] = useState(false)

  const {login} = useContext(AuthContext)

  const onSubmitHandler = async (e) => {
    e.preventDefault()

    if (currState === 'Sign Up' && !showBio) {
      setShowBio(true)
      return
    }

    if (currState === 'Sign Up') {
      await login('signup', {
        fullname: currFullname,
        email: currEmail,
        password: currPassword,
        bio: currBio,
      })
    } else {
      await login('login', {
        email: currEmail,
        password: currPassword,
      })
    }
  }

  return (
    <div className='min-h-screen bg-cover bg-center flex items-center justify-center gap-8 sm:justify-evenly max-sm:flex-col backdrop-blur-2xl'>
      {/* -----------Logo left------------ */ }
      <img
  src={assets.logo_big}
  className="w-24 sm:w-32 md:w-50 max-w-[150px] sm:max-w-[160px] md:max-w-[200px]"
/>
      
      {/* -----------Login Form Right------------ */ }
      <form onSubmit={onSubmitHandler} className='border-2 bg-white/8 text-white border-gray-500 p-6 flex flex-col gap-6 rounded-lg shadow-lg'>
      <h2 className='font-medium text-2xl flex justify-between items-center'>
        {currState}
        
      </h2>
      {currState === 'Sign Up' && !showBio && 
      <input type='text' onChange={(e) => setCurrFullname(e.target.value)} value={currFullname}
       placeholder='Name' required className='bg-transparent border-2 border-gray-500 rounded-md p-2 focus:outline-none ' />}
      {
        !showBio && (
          <>
            <input onChange={(e) => setCurrEmail(e.target.value)} value={currEmail}
            type='email' placeholder='Email' required className='bg-transparent border-2 border-gray-500 rounded-md p-2 focus:outline-none ' />
            <input onChange={(e) => setCurrPassword(e.target.value)} value={currPassword}
            type='password' placeholder='Password' required className='bg-transparent border-2 border-gray-500 rounded-md p-2 focus:outline-none ' />
          </>
        )
      }
      {
        currState === 'Sign Up' && showBio && (
          <textarea onChange={(e) => setCurrBio(e.target.value)} value={currBio}
          placeholder='Bio........' rows={4} required className='bg-transparent border-2 border-gray-500 rounded-md p-2 focus:outline-none ' />
        )
      }
      <button type='submit' className='bg-gradient-to-r from-blue-500 to-purple-500 text-white rounded-md p-2 cursor-pointer '>
        { currState === 'Sign Up' && !showBio ? 'Create Account' : currState === 'Sign Up' && showBio ? 'Submit' : 'Login' }
      </button>
      <div className="flex items-center gap-2">
        <input type='checkbox' required className='accent-blue-500' />
        <p className='text-sm text-gray-500 m-0'>Agree to the terms of User Policy</p>
      </div>
      <div className='flex flex-col gap-2 '>
      {currState === 'Sign Up' ? (
        <p className='text-sm text-gray-500 m-0'>
          Already have an account? 
          <span
            className='text-blue-500 cursor-pointer'
            onClick={() => { setCurrState('Login'); setShowBio(false); }}
          >
            Login
          </span>
        </p>
      ) : (
        <p className='text-sm text-gray-500 m-0'>Don't have an account? <span className='text-blue-500 cursor-pointer' onClick={() => setCurrState('Sign Up')}>Sign Up</span></p>
      )}
      </div>

      </form>

    </div>
  )
}

export default LoginPage