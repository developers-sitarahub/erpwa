import express from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import CampaignController from "../controllers/campaign.controller.js";

const router = express.Router();

router.use(authenticate);

// Template campaign
router.post("/template", CampaignController.createTemplateCampaign);

// Image campaign
router.post("/image", CampaignController.createImageCampaign);

// Stop a campaign
router.post("/:id/stop", CampaignController.stopCampaign);

// Who replied to the campaigns
router.get("/replies", CampaignController.getReplies);

// List campaigns
router.get("/", CampaignController.listCampaigns);

export default router;
