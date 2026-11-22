import express from "express";
import {
    redeemCode,
} from "../controllers/invitationCodeController.js";
import { protectRoute } from "../middleware/auth.js";
import { protectCsrf } from "../middleware/csrf.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import {
    validateRedeemInvitationCode,
} from "../middleware/invitationCodeValidation.js";

const invitationCodesRoutes = express.Router();
const redeemLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 10 });

invitationCodesRoutes.use(protectRoute, protectCsrf);
invitationCodesRoutes.post(
    "/redeem",
    redeemLimit,
    validateRedeemInvitationCode,
    redeemCode,
);

export default invitationCodesRoutes;
