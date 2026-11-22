import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const AUTH_COOKIE_NAME = "auth_token";
export const CSRF_COOKIE_NAME = "csrf_token";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const isProduction = () => process.env.NODE_ENV === "production";

const cookieOptions = () => ({
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
});

const csrfSignature = (value) =>
    createHmac("sha256", process.env.JWT_SECRET)
        .update(value)
        .digest("hex");

export const createCsrfToken = () => {
    const nonce = randomBytes(32).toString("hex");
    const issuedAt = Date.now().toString();
    const signedValue = `${issuedAt}.${nonce}`;
    return `${signedValue}.${csrfSignature(signedValue)}`;
};

const safeEqual = (first, second) => {
    const firstBuffer = Buffer.from(first);
    const secondBuffer = Buffer.from(second);
    return firstBuffer.length === secondBuffer.length
        && timingSafeEqual(firstBuffer, secondBuffer);
};

export const isValidCsrfToken = (token) => {
    if (typeof token !== "string") return false;
    const [issuedAt, nonce, signature, ...extraParts] = token.split(".");
    if (
        extraParts.length > 0
        || !/^\d{13}$/.test(issuedAt)
        || !/^[a-f0-9]{64}$/.test(nonce)
        || !/^[a-f0-9]{64}$/.test(signature)
    ) {
        return false;
    }

    const timestamp = Number(issuedAt);
    const age = Date.now() - timestamp;
    if (!Number.isSafeInteger(timestamp) || age < -60_000 || age > SEVEN_DAYS_MS) {
        return false;
    }

    return safeEqual(signature, csrfSignature(`${issuedAt}.${nonce}`));
};

export const csrfTokensMatch = (first, second) =>
    typeof first === "string"
    && typeof second === "string"
    && safeEqual(first, second);

export const readCookie = (cookieHeader, name) => {
    if (typeof cookieHeader !== "string") return null;

    for (const part of cookieHeader.split(";")) {
        const separator = part.indexOf("=");
        if (separator === -1) continue;

        if (part.slice(0, separator).trim() !== name) continue;
        try {
            return decodeURIComponent(part.slice(separator + 1).trim());
        } catch {
            return null;
        }
    }

    return null;
};

export const setAuthCookie = (res, token, expiresAt) => {
    const maxAge = expiresAt
        ? Math.max(0, expiresAt * 1000 - Date.now())
        : SEVEN_DAYS_MS;
    res.cookie(AUTH_COOKIE_NAME, token, {
        ...cookieOptions(),
        httpOnly: true,
        maxAge,
    });
};

export const clearAuthCookie = (res) => {
    res.clearCookie(AUTH_COOKIE_NAME, {
        ...cookieOptions(),
        httpOnly: true,
    });
};

export const setCsrfCookie = (res, token) => {
    res.cookie(CSRF_COOKIE_NAME, token, {
        ...cookieOptions(),
        httpOnly: false,
        maxAge: SEVEN_DAYS_MS,
    });
};
