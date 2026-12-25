import CampaignService from "../services/campaign.service.js";
import { getCampaignReplies } from "../services/campaignReplies.service.js";

class CampaignController {
  static async createTemplateCampaign(req, res) {
    try {
      const result = await CampaignService.createTemplateCampaign(
        req.user,
        req.body
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }

  static async createImageCampaign(req, res) {
    try {
      const result = await CampaignService.createImageCampaign(
        req.user,
        req.body
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }

  static async stopCampaign(req, res) {
    try {
      const result = await CampaignService.stopCampaign(
        req.user,
        req.params.id
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }

  static async getReplies(req, res) {
    try {
      res.json(await getCampaignReplies(req.user));
    } catch (err) {
      console.error("Failed to load campaign replies:", err);
      res.status(500).json({ error: "Couldn't load the replies" });
    }
  }

  static async listCampaigns(req, res) {
    try {
      const result = await CampaignService.listCampaigns(req.user);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
}

export default CampaignController;
