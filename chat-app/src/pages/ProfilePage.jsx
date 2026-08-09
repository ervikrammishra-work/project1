import React ,{ useContext} from 'react'
import { useNavigate } from 'react-router-dom'
import { useState } from 'react'
import assets from '../assets/assets'
import { AuthContext } from '../context/Authcontext.jsx' 

const ProfilePage = () => {

  const { authUser, updateProfile } = useContext(AuthContext)
  const [selectedImg, setSelectedImg] = useState(null)
  const navigate = useNavigate();
  const [name , setName] = useState(authUser?.fullname || "")
  const [bio , setBio] = useState(authUser?.bio || "hello there, i am using chat app")


  const handleSubmit = async(e) => {
    e.preventDefault();

    if(!selectedImg){
      await updateProfile({fullname : name , bio});
      navigate("/");
      return;
    }

    const render = new FileReader();
    render.readAsDataURL(selectedImg);
    render.onload = async () => {
      const base64Img = render.result;
      await updateProfile({fullname : name , bio , profilePic : base64Img});
      navigate("/");
    }
    
  }
  return (
    <div className='min-h-screen bg-cover bg-center bg-no-repeat flex items-center justify-center' >
      <div className='w-5/6 max-w-2xl backdrop-blur-2xl text-gray-300 border-2 border-gray-600 rounded-lg flex items-center justify-between max-sm-flex-col-reverse rounded-lg'>
        <form onSubmit={handleSubmit} className='flex flex-col gap-5 p-11 flex-1'>
          <h3 className='text-lg'>Profile Details</h3>
          <label htmlFor="avatar" className='flex items-center gap-3 cursor-pointer'>
            <input onChange={(e) => setSelectedImg(e.target.files[0])} type="file" id='avatar' accept='.jpg, .jpeg, .png' className='hidden' />
            <img src={selectedImg ? URL.createObjectURL(selectedImg) : assets.avatar_icon} alt="" className={` w-12 h-12 ${selectedImg && "rounded-full" }`}/>
            upload Profile Picture
          </label>
          <input value={name} onChange={(e) => setName(e.target.value)} type="text" required placeholder='name' className='bg-transparent border-2 border-gray-600 rounded-lg p-2 focus-outline-none focus-ring outline-none' />
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder='bio' className='bg-transparent border-2 border-gray-600 rounded-lg p-2 focus-outline-none focus-ring outline-none' />
          <button type='submit'>save</button>

        </form>
        <img className={`aspect-square rounded-lg max-w-44 max-sm:mt-10 mx-10 ${selectedImg && "rounded-full" }`} src={ authUser?.profilePic || assets.logo_icon } alt="" />
      </div>
    </div>
  )
}

export default ProfilePage