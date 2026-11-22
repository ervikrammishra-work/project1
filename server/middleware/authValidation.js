const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const invalid = (res, message = "Invalid request details") =>
    res.status(400).json({ success: false, message });

export const validateSignup = (req, res, next) => {
    const { fullname, email, password, bio } = req.body ?? {};
    if (!fullname || !email || !password || !bio) {
        return invalid(res, "Missing details");
    }
    if (
        typeof fullname !== "string"
        || fullname.trim().length === 0
        || fullname.trim().length > 100
        || typeof email !== "string"
        || email.trim().length > 254
        || !EMAIL_PATTERN.test(email.trim())
        || typeof password !== "string"
        || password.length < 6
        || password.length > 128
        || typeof bio !== "string"
        || bio.length > 200
    ) {
        return invalid(res, "Invalid signup details");
    }

    req.body.fullname = fullname.trim();
    req.body.email = email.trim();
    req.body.bio = bio.trim();
    return next();
};

export const validateLogin = (req, res, next) => {
    const { email, password } = req.body ?? {};
    if (
        typeof email !== "string"
        || email.trim().length > 254
        || !EMAIL_PATTERN.test(email.trim())
        || typeof password !== "string"
        || password.length === 0
        || password.length > 128
    ) {
        return invalid(res, "Invalid credentials");
    }

    req.body.email = email.trim();
    return next();
};

export const validateProfileUpdate = (req, res, next) => {
    const { fullname, bio, profilePic } = req.body ?? {};
    if (
        typeof fullname !== "string"
        || fullname.trim().length === 0
        || fullname.trim().length > 100
        || typeof bio !== "string"
        || bio.length > 200
        || (profilePic !== undefined && typeof profilePic !== "string")
        || (typeof profilePic === "string" && profilePic.length > 4 * 1024 * 1024)
    ) {
        return invalid(res, "Invalid profile details");
    }

    req.body.fullname = fullname.trim();
    req.body.bio = bio.trim();
    return next();
};
