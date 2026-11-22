import express from "express";
import { acceptInvitation } from "../controllers/sessionController.js";
import { protectRoute } from "../middleware/auth.js";
import { protectCsrf } from "../middleware/csrf.js";
import { validateEmptyBody } from "../middleware/sessionValidation.js";

const invitationsRoutes = express.Router();

invitationsRoutes.use(protectRoute, protectCsrf);
invitationsRoutes.post("/:token/accept", validateEmptyBody, acceptInvitation);

export default invitationsRoutes;
