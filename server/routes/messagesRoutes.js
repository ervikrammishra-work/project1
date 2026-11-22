import express from "express" ;
import { protectRoute } from "../middleware/auth.js";
import { protectCsrf } from "../middleware/csrf.js";
import { getMessages, getUsersForSidebar, markMessageAsSeen ,sendMessage } from "../controllers/messageController.js";
import {
    validateDirectMessage,
    validateMessageId,
    validateRecipientId,
} from "../middleware/messageValidation.js";

const messageRoutes = express.Router();

messageRoutes.use(protectRoute);
messageRoutes.use(protectCsrf);

messageRoutes.get("/users", getUsersForSidebar);
messageRoutes.get("/:id", validateRecipientId, getMessages);
messageRoutes.put("/mark/:id", validateMessageId, markMessageAsSeen);
messageRoutes.post("/send/:id", validateRecipientId, validateDirectMessage, sendMessage);

export default messageRoutes ;
