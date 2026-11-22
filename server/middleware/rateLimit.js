export const createRateLimiter = ({ windowMs, maxRequests }) => {
    const requestsByIp = new Map();

    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || "unknown";
        const current = requestsByIp.get(key);
        const entry = !current || current.resetAt <= now
            ? { count: 0, resetAt: now + windowMs }
            : current;

        entry.count += 1;
        requestsByIp.set(key, entry);

        if (requestsByIp.size > 10000) {
            for (const [ip, record] of requestsByIp) {
                if (record.resetAt <= now) requestsByIp.delete(ip);
            }
        }

        if (entry.count > maxRequests) {
            res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
            return res.status(429).json({
                success: false,
                message: "Too many attempts. Please try again later.",
            });
        }

        return next();
    };
};
