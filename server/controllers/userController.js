import User from "../models/User.js";
import bcrypt from "bcryptjs";
import { generateToken } from "../lib/utils.js";
import cloudinary from "../lib/cloudinary.js";
//signup for a new user
export const signup = async (req, res) => {
  
    const { fullname, email, password ,bio } = req.body;
    try {
        if (!fullname || !email || !password || !bio) {
            return res.status(400).json({ success: false, message: "Missing details" });
        }
        const user = await User.findOne({ email });
        if (user) {
            return res.status(400).json({ success: false, message: "Account already exists" });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUser = await User.create({
            fullname,
            email,
            password: hashedPassword,
            bio
        });

        const token = generateToken(newUser._id);

        return res.status(201).json({ success: true, user: newUser, token, message: "Account created successfully" });
    }catch (error) {
        console.log(error.message);
        return res.status(500).json({ success: false, message: "Error creating user", error: error.message });
    }

}

export const login = async (req, res) => {
    
    try{
        const { email, password  } = req.body;
        const userData = await User.findOne({ email });

        if (!userData) {
            return res.status(400).json({ success: false, message: "Invalid credentials" });
        }

        const isPasswordCorrect = await bcrypt.compare(password, userData.password);
        
        if(!isPasswordCorrect){
            return res.status(400).json({ success: false, message: "Invalid credentials" });
        }

        const token = generateToken(userData._id);
        return res.json({ success: true, user: userData, token, message: "Login successful" });
    }
    catch(error){
        console.log(error.message);
        return res.status(500).json({ success: false, message: "Error logging in", error: error.message });
    }
}
// controler to check if user is authenticated
export const checkAuth = (req, res) => {
    res.json({success: true, message: "User is authenticated", user: req.user});
}

export const updateProfile = async (req, res) => {
    try {
        const{ profilePic ,bio ,fullname } = req.body;
        const userId = req.user._id;
        let updatedUser ;

        if(!profilePic){
            updatedUser =await User.findByIdAndUpdate(userId, {bio, fullname}, {new: true});
            
        }else{
            const upload = await cloudinary.uploader.upload(profilePic);
            updatedUser = await User.findByIdAndUpdate(userId,{profilePic: upload.secure_url, bio, fullname}, {new: true});
            res.json({success: true, message: "Profile updated successfully", user: updatedUser});
        }
    }
    catch (error) {
        console.log(error.message);
        res.json({success: false, message: "Error updating profile", error: error.message});
    }
}