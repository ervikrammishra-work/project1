//middleware to protect routes
import jwt from "jsonwebtoken";
import User from "../models/User.js";


export const protectRoute = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization || req.headers.Authorization;
        const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;

        if (!token) {
            return res.status(401).json({ success: false, message: "Not authorized" });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId).select("-password");
        
        if (!user) {
            return res.status(401).json({ success: false, message: "User not found" });
        }

        req.user = user;
        next();
    }
    catch (error) {
        console.log(error.message);
        res.status(401).json({ success: false, message: "Not authorized", error: error.message });
    }
}
