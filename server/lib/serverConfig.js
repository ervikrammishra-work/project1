const DEVELOPMENT_ORIGINS = ["http://localhost:5173"];

export const getAllowedOrigins = () => {
    const configuredOrigins = process.env.CLIENT_ORIGINS
        || process.env.CLIENT_ORIGIN;
    const origins = configuredOrigins
        ? configuredOrigins.split(",").map((origin) => origin.trim()).filter(Boolean)
        : DEVELOPMENT_ORIGINS;

    return [...new Set(origins)];
};

export const assertServerConfig = () => {
    const secret = process.env.JWT_SECRET;
    if (typeof secret !== "string" || secret.length === 0) {
        throw new Error("JWT_SECRET must be configured");
    }

    if (process.env.NODE_ENV === "production") {
        if (secret.trim().length < 32) {
            throw new Error("JWT_SECRET must contain at least 32 characters in production");
        }
        if (!process.env.CLIENT_ORIGINS && !process.env.CLIENT_ORIGIN) {
            throw new Error("CLIENT_ORIGIN or CLIENT_ORIGINS must be configured in production");
        }
    }

    const origins = getAllowedOrigins();
    if (origins.length === 0) {
        throw new Error("At least one client origin must be configured");
    }
    for (const origin of origins) {
        try {
            const parsedOrigin = new URL(origin);
            if (
                parsedOrigin.origin !== origin
                || (process.env.NODE_ENV === "production" && parsedOrigin.protocol !== "https:")
            ) {
                throw new Error();
            }
        } catch {
            throw new Error("Configured client origins must be valid origins");
        }
    }
};
