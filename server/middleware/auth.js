//middleware to protect routes
import User from "../models/User.js";
import { AUTH_COOKIE_NAME, readCookie } from "../lib/authCookies.js";
import { verifyAccessToken } from "../lib/authToken.js";

const unauthorized = (res) =>
    res.status(401).json({ success: false, message: "Not authorized" });

const getRequestToken = (req) => {
    const cookieToken = readCookie(req.headers.cookie, AUTH_COOKIE_NAME);
    if (cookieToken) return cookieToken;

    const authorization = req.get("authorization");
    if (typeof authorization !== "string") return null;
    const match = authorization.match(/^Bearer ([^\s]+)$/i);
    return match?.[1] ?? null;
};

export const protectRoute = async (req, res, next) => {
    const token = getRequestToken(req);
    if (!token) return unauthorized(res);

    let decoded;
    try {
        decoded = verifyAccessToken(token);
    } catch {
        return unauthorized(res);
    }

    try {
        const user = await User.findById(decoded.userId).select("-password");
        if (!user) return unauthorized(res);

        req.user = user;
        req.authToken = token;
        req.authClaims = decoded;
        return next();
    } catch {
        console.error("HTTP authentication lookup failed");
        return res.status(500).json({
            success: false,
            message: "Authentication service unavailable",
        });
    }
};
