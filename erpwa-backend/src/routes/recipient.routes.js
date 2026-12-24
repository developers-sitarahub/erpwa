import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import {
  getAllRecipients,
  getSessionActiveRecipients,
} from "../controllers/recipient.controller.js";

const router = Router();

router.use(authenticate);

router.get("/all", getAllRecipients);
router.get("/session-active", getSessionActiveRecipients);

export default router;
