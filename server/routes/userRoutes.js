import express from "express";
import {
    signup,
    login,
    logout,
    migrateLegacyAuth,
    checkAuth,
    getPresence,
    updateProfile,
} from "../controllers/userController.js";
import { protectRoute } from "../middleware/auth.js";
import { protectCsrf, issueCsrfToken } from "../middleware/csrf.js";
import { validateLogin, validateProfileUpdate, validateSignup } from "../middleware/authValidation.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const userRoutes = express.Router();

const signupRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 5 });
const loginRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 10 });

userRoutes.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

userRoutes.get("/csrf", issueCsrfToken);
userRoutes.post("/signup", signupRateLimit, protectCsrf, validateSignup, signup);
userRoutes.post("/login", loginRateLimit, protectCsrf, validateLogin, login);
userRoutes.post("/logout", protectCsrf, logout);
userRoutes.post("/migrate", protectRoute, protectCsrf, migrateLegacyAuth);
userRoutes.get("/check", protectRoute, checkAuth);
userRoutes.get("/presence/:userId", protectRoute, getPresence);
userRoutes.put("/update-profile", protectRoute, protectCsrf, validateProfileUpdate, updateProfile);

export default userRoutes;