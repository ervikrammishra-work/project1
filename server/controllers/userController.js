import User from "../models/User.js";
import bcrypt from "bcryptjs";
import { generateToken } from "../lib/utils.js";
import cloudinary from "../lib/cloudinary.js";
import { clearAuthCookie, setAuthCookie } from "../lib/authCookies.js";
import { getSharedPresence } from "../lib/presenceRedis.js";
import { authorizePresenceLookup } from "../services/presenceAuthorizationService.js";
import { getPersistedLastSeen } from "../services/presencePersistenceService.js";

const toPublicUser = (user) => {
    const publicUser = user.toObject();
    delete publicUser.password;
    return publicUser;
};

//signup for a new user
export const signup = async (req, res) => {
    const { fullname, email, password ,bio } = req.body;
    try {
        const user = await User.findOne({ email });
        if (user) {
            return res.status(409).json({ success: false, message: "Account already exists" });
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
        setAuthCookie(res, token);

        return res.status(201).json({ success: true, user: toPublicUser(newUser), message: "Account created successfully" });
    }catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Account already exists" });
        }
        console.error("Signup failed");
        return res.status(500).json({ success: false, message: "Error creating user" });
    }

}

export const login = async (req, res) => {
    try{
        const { email, password  } = req.body;
        const userData = await User.findOne({ email });

        if (!userData) {
            return res.status(401).json({ success: false, message: "Invalid credentials" });
        }

        const isPasswordCorrect = await bcrypt.compare(password, userData.password);
        
        if(!isPasswordCorrect){
            return res.status(401).json({ success: false, message: "Invalid credentials" });
        }

        const token = generateToken(userData._id);
        setAuthCookie(res, token);
        return res.json({ success: true, user: toPublicUser(userData), message: "Login successful" });
    }
    catch{
        console.error("Login failed");
        return res.status(500).json({ success: false, message: "Error logging in" });
    }
}

export const logout = (req, res) => {
    clearAuthCookie(res);
    return res.json({ success: true, message: "Logged out successfully" });
};

export const migrateLegacyAuth = (req, res) => {
    setAuthCookie(res, req.authToken, req.authClaims.exp);
    return res.json({
        success: true,
        user: toPublicUser(req.user),
        message: "Authentication migrated",
    });
};

// controler to check if user is authenticated
export const checkAuth = (req, res) => {
    res.json({success: true, message: "User is authenticated", user: req.user});
}

export const getPresence = async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.userId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid userId",
        });
    }
    const presence = getSharedPresence();
    if (!presence) {
        return res.status(503).json({
            success: false,
            message: "Presence unavailable",
        });
    }
    try {
        const authorizedIds = await authorizePresenceLookup(
            req.user._id.toString(),
            [req.params.userId],
        );
        if (authorizedIds.length === 0) {
            return res.status(403).json({
                success: false,
                message: "Presence access denied",
            });
        }
        const state = await presence.getPresence(req.params.userId);
        if (state.state === "UNKNOWN") {
            state.lastSeen = await getPersistedLastSeen(req.params.userId);
        }
        return res.json({ success: true, presence: state });
    } catch (error) {
        console.error("REST presence lookup failed", { name: error?.name });
        return res.status(503).json({
            success: false,
            message: "Presence unavailable",
        });
    }
};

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
        }
        res.json({success: true, message: "Profile updated successfully", user: toPublicUser(updatedUser)});
    }
    catch {
        console.error("Profile update failed");
        res.status(500).json({success: false, message: "Error updating profile"});
    }
}