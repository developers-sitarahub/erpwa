import prisma from "../prisma.js";
import { logActivity } from "./activityLog.service.js";
import {
  getTemplateVariables,
  resolveVariables,
} from "../utils/templateVariables.js";
import { cleanNumber, findLeadByNumber } from "../utils/phoneNumber.js";
import { getCampaignCosts } from "./messageCost.service.js";

class CampaignService {
  static async createTemplateCampaign(user, payload) {
    const vendorId = user.vendorId;

    // Fetch phone number ID to scope messages
    const vendor = await prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { whatsappPhoneNumberId: true, subscriptionPlan: true },
    });
    const whatsappPhoneNumberId = vendor?.whatsappPhoneNumberId || null;
    const conversationLimit = vendor?.subscriptionPlan?.conversationLimit ?? -1;
    let currentConversationCount = conversationLimit !== -1
      ? await prisma.conversation.count({ where: { vendorId, initiatedBy: "vendor" } })
      : 0;

    const {
      name,
      templateId,
      language,
      conversationIds,
      scheduledAt,
      recipients,
      bodyVariables,
      variableModes,
    } = payload;

    if (!templateId || (!conversationIds?.length && !recipients?.length)) {
      throw new Error(
        "Template and either conversations or recipients are required",
      );
    }

    // 1️⃣ Validate template
    const template = await prisma.template.findFirst({
      where: { id: templateId, vendorId, status: "approved" },
      include: {
        languages: { where: { language: language } },
      },
    });

    if (!template) {
      throw new Error("Approved template not found");
    }

    // 1b️⃣ Check body variables
    const templateLang = template.languages[0];
    if (templateLang) {
      const requiredVariableCount = getTemplateVariables(templateLang.body).length;
      const providedCount = bodyVariables?.length || 0;

      if (requiredVariableCount > 0 && providedCount < requiredVariableCount) {
        console.warn(
          `[Campaign] Template ${template.metaTemplateName} requires ${requiredVariableCount} body variables, but only ${providedCount} provided. Using fallback values.`,
        );
      }
    }

    // 2️⃣ Process Recipients (Find/Create Conversations)
    const validConversations = [];
    const phoneNumbers = [...(recipients || [])];

    // Prioritize passed conversationIds if any (for session-based targeting)
    if (conversationIds?.length) {
      const existing = await prisma.conversation.findMany({
        where: {
          id: { in: conversationIds },
          vendorId,
          lead: { blockedAt: null }, // Removed strict opt-in check to allow re-engagement if needed, or keep it strict? Sticking to strict for safety.
        },
        include: { lead: true },
      });
      for (const conv of existing) {
        const { phoneNumber } = conv.lead;
        // A number saved with "+" or spaces goes through the lookup below
        if (cleanNumber(phoneNumber) === phoneNumber) {
          validConversations.push(conv);
        } else {
          phoneNumbers.push(phoneNumber);
        }
      }
    }

    // Process raw phone numbers (for marketing outreach)
    if (phoneNumbers.length) {
      for (const phone of phoneNumbers) {
        if (!phone) continue;
        const cleanPhone = cleanNumber(phone);
        if (!cleanPhone) continue;
        await findLeadByNumber(vendorId, cleanPhone); // Corrects a short number

        // Upsert Lead
        // Note: We don't have name/email here, just phone.
        const lead = await prisma.lead.upsert({
          where: {
            vendorId_phoneNumber: {
              vendorId,
              phoneNumber: cleanPhone,
            },
          },
          update: {},
          create: {
            vendorId,
            phoneNumber: cleanPhone,
            whatsappOptIn: true,
            optInSource: "outbound_campaign",
            status: "new",
          },
        });

        if (lead.blockedAt) continue;

        // Enforce Limits Before Upsert
        const existingConv = await prisma.conversation.findUnique({
          where: { vendorId_leadId: { vendorId, leadId: lead.id } }
        });

        if (!existingConv && conversationLimit !== -1) {
          if (currentConversationCount >= conversationLimit) {
            throw new Error(`Subscription limit reached. Your plan allows initiating up to ${conversationLimit} conversations.`);
          }
          currentConversationCount++;
        }

        // Upsert Conversation
        const conv = await prisma.conversation.upsert({
          where: {
            vendorId_leadId: {
              vendorId,
              leadId: lead.id,
            },
          },
          update: {},
          create: {
            vendorId,
            leadId: lead.id,
            channel: "whatsapp",
            isOpen: true,
            initiatedBy: "vendor",
          },
          include: { lead: true },
        });

        // Avoid duplicates if also passed in conversationIds
        if (!validConversations.find((c) => c.id === conv.id)) {
          validConversations.push(conv);
        }
      }
    }

    if (!validConversations.length) {
      throw new Error("No valid recipients or conversations found");
    }

    // 3️⃣ Create campaign
    const campaign = await prisma.campaign.create({
      data: {
        vendorId,
        type: "TEMPLATE",
        templateId,
        name,
        status: scheduledAt ? "scheduled" : "draft",
        scheduledAt,
        createdBy: user.id, // 🔒 Track who created this campaign
      },
    });

    // 4️⃣ Queue messages
    const messages = [];

    for (const conv of validConversations) {
      // Compute per-recipient body variables
      const recipientBodyVariables = resolveVariables({
        text: templateLang?.body,
        values: bodyVariables,
        sources: variableModes,
        lead: conv.lead,
      });

      messages.push(
        prisma.message.create({
          data: {
            vendorId,
            whatsappPhoneNumberId,
            conversationId: conv.id,
            campaignId: campaign.id,
            direction: "outbound",
            channel: "whatsapp",
            messageType: "template",
            status: "queued",
            outboundPayload: {
              templateId,
              language,
              bodyVariables: recipientBodyVariables,
            },
          },
        }),
      );
    }

    await Promise.all(messages);

    // ✅ Update campaign stats
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { totalMessages: messages.length },
    });
    // Auto-activate if not scheduled, unless it was stopped meanwhile
    await prisma.campaign.updateMany({
      where: { id: campaign.id, status: { not: "stopped" } },
      data: { status: scheduledAt ? "scheduled" : "active" },
    });

    // 📝 Log campaign creation
    await logActivity({
      vendorId,
      status: "success",
      event: "Campaign Created",
      type: "Template Campaign",
      payload: {
        campaignId: campaign.id,
        campaignName: name,
        type: "TEMPLATE",
        recipientCount: validConversations.length,
        scheduledAt: scheduledAt,
      },
    });

    return {
      success: true,
      campaignId: campaign.id,
      queuedMessages: messages.length,
    };
  }
  static async createImageCampaign(user, payload) {
    const vendorId = user.vendorId;

    // Fetch phone number ID to scope messages
    const vendor = await prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { whatsappPhoneNumberId: true },
    });
    const whatsappPhoneNumberId = vendor?.whatsappPhoneNumberId || null;

    const {
      name,
      categoryId,
      subCategoryId,
      imageLimit = 100,
      captionMode,
      conversationIds,
      imageIds, // ✅ Extract imageIds
    } = payload;

    if (!conversationIds?.length) {
      throw new Error("Conversations required");
    }

    if (!categoryId && !subCategoryId) {
      throw new Error("Category or subcategory required");
    }

    // 1️⃣ Fetch images
    const MAX_IMAGES_PER_CONVERSATION = 30;
    const finalLimit = Math.min(
      imageIds?.length || imageLimit,
      MAX_IMAGES_PER_CONVERSATION,
    );

    const where = {
      vendorId,
    };

    // If specific images selected, use them. Otherwise fallback to category
    if (imageIds && imageIds.length > 0) {
      where.id = { in: imageIds };
    } else {
      if (subCategoryId) where.subCategoryId = subCategoryId;
      else where.categoryId = categoryId;
    }

    // Fetch images
    const images = await prisma.galleryImage.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    // 🚨 HARD SAFETY CAP
    const safeImages = images.slice(0, finalLimit);

    if (!safeImages.length) {
      throw new Error("No images found");
    }

    // 2️⃣ Fetch conversations (session active only)
    const now = new Date();

    const conversations = await prisma.conversation.findMany({
      where: {
        id: { in: conversationIds },
        vendorId,
        sessionExpiresAt: { gt: now },
        lead: {
          whatsappOptIn: true,
          blockedAt: null,
        },
      },
      include: { lead: true },
    });

    if (!conversations.length) {
      throw new Error("No session-active conversations");
    }

    // 3️⃣ Create campaign
    const campaign = await prisma.campaign.create({
      data: {
        vendorId,
        type: "IMAGE",
        categoryId,
        subCategoryId,
        imageLimit,
        captionMode,
        name,
        status: "draft",
        createdBy: user.id, // 🔒 Track who created this campaign
      },
    });

    let totalQueued = 0;

    // 4️⃣ Queue messages + media + delivery
    for (const conv of conversations) {
      for (const image of safeImages) {
        let caption = null;

        if (captionMode === "TITLE") {
          caption = image.title;
        } else if (captionMode === "DESCRIPTION") {
          caption = image.description;
        } else if (captionMode === "FULL") {
          // Build a comprehensive caption with all available information
          const parts = [];

          if (image.title) {
            parts.push(`*${image.title}*`);
          }

          if (image.description) {
            parts.push(image.description);
          }

          if (image.price) {
            const currency = image.priceCurrency || "USD";
            const priceSymbol =
              currency === "INR" ? "₹" : currency === "USD" ? "$" : currency;
            parts.push(`\n💰 Price: ${priceSymbol}${image.price}`);
          }

          caption = parts.length > 0 ? parts.join("\n\n") : null;
        }

        const message = await prisma.message.create({
          data: {
            vendorId,
            whatsappPhoneNumberId,
            conversationId: conv.id,
            campaignId: campaign.id,
            direction: "outbound",
            channel: "whatsapp",
            messageType: "image",
            status: "queued",
          },
        });

        const media = await prisma.messageMedia.create({
          data: {
            messageId: message.id,
            mediaType: "image",
            mimeType: "image/jpeg",
            mediaUrl: image.s3Url,
            caption,
          },
        });

        await prisma.messageDelivery.create({
          data: {
            messageId: message.id,
            messageMediaId: media.id,
            conversationId: conv.id,
            status: "queued",
          },
        });

        totalQueued++;
      }
    }

    // ✅ Update campaign stats
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { totalMessages: totalQueued },
    });
    // Auto-activate, unless it was stopped meanwhile
    await prisma.campaign.updateMany({
      where: { id: campaign.id, status: { not: "stopped" } },
      data: { status: "active" },
    });

    // 📝 Log campaign creation
    await logActivity({
      vendorId,
      status: "success",
      event: "Campaign Created",
      type: "Image Campaign",
      payload: {
        campaignId: campaign.id,
        campaignName: name,
        type: "IMAGE",
        recipientCount: conversations.length,
        imageCount: safeImages.length,
      },
    });

    return {
      success: true,
      campaignId: campaign.id,
      conversations: conversations.length,
      imagesPerConversation: images.length,
      totalMessagesQueued: totalQueued,
    };
  }

  /** Stops a campaign: messages not sent yet are cancelled for good. */
  static async stopCampaign(user, id) {
    const where = { id, vendorId: user.vendorId };
    // 🔒 Sales users can only stop their own campaigns
    if (user.role === "sales") where.createdBy = user.id;

    const campaign = await prisma.campaign.findFirst({ where });
    if (!campaign) throw new Error("Campaign not found");

    const unsent = { campaignId: id, status: "queued" };
    if ((await prisma.message.count({ where: unsent })) === 0) {
      throw new Error("This campaign has no messages left to stop");
    }

    // The status goes first, so the worker stops picking up its messages
    await prisma.campaign.update({
      where: { id },
      data: { status: "stopped", completedAt: new Date() },
    });
    const { count } = await prisma.message.updateMany({
      where: unsent,
      data: { status: "cancelled" },
    });

    await logActivity({
      vendorId: user.vendorId,
      status: "success",
      event: "Campaign Stopped",
      type: campaign.type === "IMAGE" ? "Image Campaign" : "Template Campaign",
      payload: {
        campaignId: id,
        campaignName: campaign.name,
        cancelledMessages: count,
      },
    });

    return { success: true, cancelledMessages: count };
  }

  static async listCampaigns(user) {
    const vendorId = user.vendorId;
    const where = { vendorId };

    // 🔒 ROLE-BASED FILTERING: Sales users only see their own campaigns
    if (user.role === "sales") {
      where.createdBy = user.id;
    }

    const campaigns = await prisma.campaign.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { template: true },
    });

    // The list must still load when the costs can't be worked out
    const costs = await getCampaignCosts(vendorId).catch((err) => {
      console.error("[Costs] Campaign costs failed:", err.message);
      return null;
    });

    // Enrich with actual message stats from Message table
    const enriched = await Promise.all(
      campaigns.map(async (c) => {
        // Count distinct conversations (recipients)
        const recipients = await prisma.message.groupBy({
          by: ["conversationId"],
          where: { campaignId: c.id },
        });

        // Count messages by status (compute actual sent/failed counts)
        const messageStats = await prisma.message.groupBy({
          by: ["status"],
          where: { campaignId: c.id },
          _count: { id: true },
        });

        // Calculate totals from actual database
        const totalMessages = messageStats.reduce(
          (sum, stat) => sum + stat._count.id,
          0,
        );
        const sentMessages = messageStats
          .filter(
            (stat) =>
              stat.status === "sent" ||
              stat.status === "delivered" ||
              stat.status === "read",
          )
          .reduce((sum, stat) => sum + stat._count.id, 0);
        const failedMessages = messageStats
          .filter((stat) => stat.status === "failed")
          .reduce((sum, stat) => sum + stat._count.id, 0);

        const cancelledMessages = messageStats
          .filter((stat) => stat.status === "cancelled")
          .reduce((sum, stat) => sum + stat._count.id, 0);

        // Determine actual status based on real message completion
        let actualStatus = c.status;

        if (totalMessages > 0 && c.status !== "stopped") {
          // If all messages are sent/failed, mark as completed
          if (sentMessages + failedMessages >= totalMessages) {
            actualStatus = "completed";
          }
          // If NO messages sent yet, mark as pending (in queue, worker not started)
          else if (sentMessages === 0 && failedMessages === 0) {
            actualStatus = "pending";
          }
          // If some messages sent, mark as active (worker is processing)
          else if (sentMessages > 0) {
            actualStatus = "active";
          }
          // If scheduled for future
          else if (c.scheduledAt && new Date(c.scheduledAt) > new Date()) {
            actualStatus = "scheduled";
          }
        }

        return {
          ...c,
          recipientCount: recipients.length,
          totalMessages, // Use computed value
          sentMessages, // Use computed value
          failedMessages, // Use computed value
          cancelledMessages,
          spent: costs && (costs.get(c.id)?.spent || 0),
          status: actualStatus,
        };
      }),
    );

    // Sort by status priority: Active > Pending > Draft > Completed
    const statusPriority = {
      active: 1,
      scheduled: 2,
      pending: 2,
      draft: 3,
      stopped: 4,
      completed: 4,
      failed: 5,
    };

    return enriched.sort((a, b) => {
      const pA = statusPriority[a.status] || 99;
      const pB = statusPriority[b.status] || 99;
      if (pA !== pB) return pA - pB;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
  }
}

export default CampaignService;
