import prisma from "../prisma.js";
import { enforceChatbotLimit } from "../utils/subscription.js";
import { getKeywords } from "../utils/workflowKeywords.js";

export const createWorkflow = async (req, res) => {
  try {
    const { id, name, description, triggerKeyword, nodes, edges } = req.body;
    const vendorId = req.user.vendorId;

    if (!triggerKeyword) {
      return res.status(400).json({ error: "Trigger keyword is required" });
    }

    // Two chatbots can't share a keyword: only one of them would ever reply
    const keywords = getKeywords({ triggerKeyword, nodes });
    if (keywords.length === 0) {
      return res.status(400).json({ error: "Trigger keyword is required" });
    }
    const others = await prisma.workflow.findMany({
      where: { vendorId, ...(id ? { id: { not: id } } : {}) },
    });
    for (const other of others) {
      const shared = getKeywords(other).find((k) => keywords.includes(k));
      if (shared) {
        return res.status(400).json({
          error: `"${shared}" is already used by "${other.name}". Load that workflow to change it, or use another keyword.`,
        });
      }
    }

    // 1. Update by ID if provided — updating is always allowed (not a new chatbot)
    if (id) {
      const existing = await prisma.workflow.findUnique({ where: { id } });
      if (existing && existing.vendorId === vendorId) {
        const updated = await prisma.workflow.update({
          where: { id },
          data: {
            name,
            description,
            triggerKeyword,
            nodes,
            edges,
          },
        });
        return res.json(updated);
      }
    }

    // 2. Creating a NEW workflow — enforce chatbot limit
    try {
      await enforceChatbotLimit(vendorId);
    } catch (limitError) {
      return res.status(403).json({ error: limitError.message });
    }

    // 3. Create new
    const workflow = await prisma.workflow.create({
      data: {
        vendorId,
        name,
        description,
        triggerKeyword,
        nodes,
        edges,
        isActive: true,
      },
    });

    res.json(workflow);
  } catch (error) {
    console.error("Create Workflow Error:", error);
    res.status(500).json({ error: "Failed to save workflow" });
  }
};

export const getWorkflows = async (req, res) => {
  try {
    const vendorId = req.user.vendorId;
    const workflows = await prisma.workflow.findMany({
      where: { vendorId },
      orderBy: { updatedAt: "desc" },
    });
    res.json(workflows);
  } catch (error) {
    console.error("Get Workflows Error:", error);
    res.status(500).json({ error: "Failed to fetch workflows" });
  }
};

export const getWorkflowById = async (req, res) => {
  try {
    const { id } = req.params;
    const vendorId = req.user.vendorId;

    const workflow = await prisma.workflow.findUnique({
      where: { id },
    });

    if (!workflow || workflow.vendorId !== vendorId) {
      return res.status(404).json({ error: "Workflow not found" });
    }

    res.json(workflow);
  } catch (error) {
    console.error("Get Workflow Error:", error);
    res.status(500).json({ error: "Failed to fetch workflow" });
  }
};

export const deleteWorkflow = async (req, res) => {
  try {
    const { id } = req.params;
    const vendorId = req.user.vendorId;

    const workflow = await prisma.workflow.findUnique({
      where: { id },
    });

    if (!workflow || workflow.vendorId !== vendorId) {
      return res.status(404).json({ error: "Workflow not found" });
    }

    await prisma.workflow.delete({ where: { id } });
    res.json({ message: "Workflow deleted successfully" });
  } catch (error) {
    console.error("Delete Workflow Error:", error);
    res.status(500).json({ error: "Failed to delete workflow" });
  }
};

export const getChatbotLimits = async (req, res) => {
  try {
    const vendorId = req.user.vendorId;

    const vendor = await prisma.vendor.findUnique({
      where: { id: vendorId },
      include: { subscriptionPlan: true },
    });

    if (!vendor || !vendor.subscriptionPlan) {
      return res.json({ limit: 0, currentCount: 0, planName: null });
    }

    const { chatbotLimit, name: planName } = vendor.subscriptionPlan;
    const count = await prisma.workflow.count({ where: { vendorId } });

    res.json({ limit: chatbotLimit, currentCount: count, planName });
  } catch (error) {
    console.error("Get Chatbot Limits Error:", error);
    res.status(500).json({ error: "Failed to get chatbot limits" });
  }
};
