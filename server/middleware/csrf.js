import {
    AUTH_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    createCsrfToken,
    csrfTokensMatch,
    isValidCsrfToken,
    readCookie,
    setCsrfCookie,
} from "../lib/authCookies.js";
import { getAllowedOrigins } from "../lib/serverConfig.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const issueCsrfToken = (req, res) => {
    const token = createCsrfToken();
    res.set("Cache-Control", "no-store");
    setCsrfCookie(res, token);
    res.json({ success: true, csrfToken: token });
};

export const protectCsrf = (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get("origin");
    if (origin && !getAllowedOrigins().includes(origin)) {
        return res.status(403).json({ success: false, message: "Invalid request origin" });
    }

    const authorization = req.get("authorization");
    const hasLegacyBearer = /^Bearer [^\s]+$/i.test(authorization ?? "");
    if (!readCookie(req.headers.cookie, AUTH_COOKIE_NAME) && hasLegacyBearer) {
        return next();
    }

    const cookieToken = readCookie(req.headers.cookie, CSRF_COOKIE_NAME);
    const headerToken = req.get("x-csrf-token");
    if (
        !cookieToken
        || !headerToken
        || !csrfTokensMatch(cookieToken, headerToken)
        || !isValidCsrfToken(headerToken)
    ) {
        return res.status(403).json({ success: false, message: "Invalid CSRF token" });
    }

    return next();
};
