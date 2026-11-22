import jwt from "jsonwebtoken";
import { getJwtSecret } from "./authToken.js";

export const generateToken = (userId) => {
    const token = jwt.sign(
        { userId: userId.toString() },
        getJwtSecret(),
        { expiresIn: "7d", algorithm: "HS256" },
    );
    return token;
}