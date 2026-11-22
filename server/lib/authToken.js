import jwt from "jsonwebtoken";

export const getJwtSecret = () => {
    const secret = process.env.JWT_SECRET;
    if (typeof secret !== "string" || secret.length === 0) {
        throw new Error("JWT_SECRET must be configured");
    }
    return secret;
};

export const verifyAccessToken = (token) => {
    const decoded = jwt.verify(token, getJwtSecret(), {
        algorithms: ["HS256"],
    });

    if (
        typeof decoded === "string"
        || typeof decoded.userId !== "string"
        || decoded.userId.length === 0
        || !Number.isSafeInteger(decoded.exp)
    ) {
        throw new jwt.JsonWebTokenError("Invalid token payload");
    }

    return decoded;
};
