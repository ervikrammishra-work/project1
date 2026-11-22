import User from "../models/User.js";
import { AUTH_COOKIE_NAME, readCookie } from "../lib/authCookies.js";
import { verifyAccessToken } from "../lib/authToken.js";

export const authenticateSocket = async (socket, next) => {
    const cookieToken = readCookie(
        socket.request.headers.cookie,
        AUTH_COOKIE_NAME,
    );
    const legacyToken = socket.handshake.auth?.token;
    const token = cookieToken || legacyToken;

    if (typeof token !== "string" || token.length === 0) {
        return next(new Error("Unauthorized"));
    }

    let decoded;
    try {
        decoded = verifyAccessToken(token);
    } catch {
        return next(new Error("Unauthorized"));
    }

    try {
        const user = await User.findById(decoded.userId).select("_id");
        if (!user) return next(new Error("Unauthorized"));

        socket.data.userId = user._id.toString();
        return next();
    } catch {
        console.error("Socket authentication lookup failed");
        return next(new Error("Authentication unavailable"));
    }
};
