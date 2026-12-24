import express from "express";
import cron from "node-cron";
import prisma from "../prisma.js";
import { getIO } from "../socket.js";
import { uploadToS3 } from "../services/media.service.js";
import { decrypt } from "../utils/encryption.js";
import {
  checkAndStartWorkflow,
  handleWorkflowResponse,
} from "../services/workflowEngine.service.js";
import {
  trackMessage,
  processConversationBilling,
} from "../services/whatsappBilling.service.js";
import {
  downloadWithRetry,
  fillInMessage,
  getCoexistenceChanges,
  handleEditOrRevoke,
  getMessageText,
  hasValidMetaSignature,
  processCoexistenceChanges,
} from "../services/whatsappCoexistence.service.js";
import {
  backUpUnits,
  retryBackups,
  runUnit,
  splitWebhook,
} from "../services/webhookBackup.service.js";

const router = express.Router();

const CHATBOT_LIMIT_MS = 60 * 60 * 1000;

/* ===============================
   HELPER: Log activity (MOVED TO SERVICE)
=============================== */
import { logActivity } from "../services/activityLog.service.js";
import { findLeadByNumber } from "../utils/phoneNumber.js";
import { getNewPersonName } from "../utils/leadName.js";
import {
  getFailureNotice,
  getMessageNotice,
} from "../services/messageNotice.service.js";

/* ===============================
   WEBHOOK VERIFICATION (META)
=============================== */
router.get("/", async (req, res) => {
  const startTime = Date.now();
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    await logActivity({
      vendorId: null,
      eventType: "verification", // Maps to event
      event: "verification",
      status: "success",
      payload: { mode, challenge: "***" },
      responseCode: 200,
      processingMs: Date.now() - startTime,
      type: "webhook",
    });
    return res.status(200).send(challenge);
  }

  await logActivity({
    vendorId: null,
    event: "verification",
    status: "error",
    payload: { mode, token: token ? "***" : null },
    responseCode: 403,
    error: "Invalid verification token",
    processingMs: Date.now() - startTime,
    type: "webhook",
  });

  return res.sendStatus(403);
});

/* ===============================
   WEBHOOK EVENT HANDLER
=============================== */
router.post("/", async (req, res) => {
  const signed = hasValidMetaSignature(
    req.rawBody,
    req.get("x-hub-signature-256"),
    process.env.META_APP_SECRET,
  );
  const units = splitWebhook(req.body).filter((unit) => {
    // These can disconnect a vendor or import chats, so require Meta's signature
    if (signed || !isCoexistence(unit)) return true;
    console.error("❌ [Coexistence] Ignored webhook with invalid signature");
    return false;
  });

  try {
    await backUpUnits(units, signed);
  } catch (err) {
    console.error("❌ Webhook backup failed:", err.message);
    return res.sendStatus(500); // Not saved, so let Meta send it again
  }

  // Not awaited: history can be slow and Meta expects a fast 200
  for (const unit of units.filter(isCoexistence)) runUnit(unit, processUnit);
  for (const unit of units.filter((u) => !isCoexistence(u))) {
    await runUnit(unit, processUnit);
  }
  return res.sendStatus(200);
});

const toBody = ({ wabaId, field, value }) => ({
  entry: [{ id: wabaId, changes: [{ field, value }] }],
});

const isCoexistence = (unit) =>
  getCoexistenceChanges(toBody(unit)).changes.length > 0;

const processUnit = (unit) =>
  isCoexistence(unit) ? processCoexistenceChanges([unit]) : processChange(unit);

/** Try messages again that couldn't be saved, or were cut off by a restart. */
export function startWebhookRetries() {
  retryBackups(processUnit);
  cron.schedule("* * * * *", () => retryBackups(processUnit));
}

/**
 * Handles one change. Returns "ignored" for messages we don't keep, or "failed"
 * when they still have to be saved.
 */
async function processChange(unit) {
  const startTime = Date.now();
  const body = toBody(unit);
  let vendorId = null;
  let eventType = "unknown";
  let direction = null;
  let phoneNumber = null;
  let messageId = null;
  let logStatus = "success";

  try {
    const { value } = unit;

    if (!value) {
      logStatus = "ignored";
      await logActivity({
        vendorId,
        whatsappBusinessId: null, // Can't resolve from empty payload
        whatsappPhoneNumberId: null,
        event: "empty",
        status: logStatus,
        payload: body,
        responseCode: 200,
        error: "No value in payload",
        processingMs: Date.now() - startTime,
        type: "webhook",
      });
      return "ignored";
    }

    /* ===============================
       Resolve Vendor
    =============================== */
    const phoneNumberId = value.metadata?.phone_number_id;
    const { wabaId } = unit;

    let vendor = null;

    if (phoneNumberId) {
      vendor = await prisma.vendor.findFirst({
        where: { whatsappPhoneNumberId: phoneNumberId },
      });
    }

    // Fallback: Try finding by WABA ID (useful for template updates which lack phone_number_id)
    if (!vendor && wabaId) {
      vendor = await prisma.vendor.findFirst({
        where: { whatsappBusinessId: wabaId },
      });
    }

    if (!vendor) {
      if (unit.isRetry) return "failed"; // Already logged the first time
      logStatus = "ignored";
      await logActivity({
        vendorId: null, // Can't resolve vendor
        whatsappBusinessId: wabaId,
        whatsappPhoneNumberId: phoneNumberId,
        event: "unknown",
        status: logStatus,
        payload: body,
        responseCode: 200,
        error: `No vendor found. PhoneID: ${phoneNumberId}, WABA ID: ${wabaId}`,
        processingMs: Date.now() - startTime,
        type: "webhook",
      });
      return "failed";
    }

    vendorId = vendor.id;

    // 🛡️ Subscription Check for Webhook
    const isExpired = vendor.subscriptionEnd && new Date(vendor.subscriptionEnd).getTime() <= new Date().getTime();
    if (isExpired && value.messages?.length) {
      await logActivity({
        vendorId,
        whatsappBusinessId: wabaId,
        whatsappPhoneNumberId: phoneNumberId,
        event: "rejected",
        status: "ignored",
        payload: body,
        responseCode: 200,
        error: "Subscription expired - incoming message ignored",
        processingMs: Date.now() - startTime,
        type: "webhook",
      });
      return "ignored";
    }

    /* =====================================================
       1️⃣ HANDLE INBOUND CUSTOMER MESSAGES
    ===================================================== */
    if (value.messages?.length) {
      eventType = "message";
      direction = "inbound";
      console.log("📨 INBOUND MESSAGE received, count:", value.messages.length);

      for (const msg of value.messages) {
        phoneNumber = msg.from;
        messageId = msg.id;
        console.log(
          "📨 Processing message from:",
          phoneNumber,
          "type:",
          msg.type,
        );

        // ✅ WhatsApp message timestamp (seconds → ms)
        const inboundAt = new Date(Number(msg.timestamp) * 1000);

        // ✅ 24 hour window from LAST inbound message
        const sessionExpiresAt = new Date(
          inboundAt.getTime() + 24 * 60 * 60 * 1000,
        );

        const whatsappMessageId = msg.id;
        const from = msg.from;

        // 🔹 Deduplication
        const exists = await prisma.message.findFirst({
          where: { vendorId: vendor.id, whatsappMessageId },
        });
        if (exists) {
          // Meta's copy replaces ours when it is more complete. Only trusted
          // when Meta signed it.
          if (unit.signed && (await fillInMessage(vendor, exists, msg))) continue;
          if (unit.isRetry) continue;
          // Log ignored duplicate
          await logActivity({
            vendorId,
            status: "ignored",
            event: "receive_duplicate",
            payload: msg,
            messageId: msg.id,
            phoneNumber: msg.from,
            direction: "inbound",
            processingMs: Date.now() - startTime,
            error: "Duplicate message",
            responseCode: 200,
            type: msg.type,
          });
          continue;
        }

        if (
          unit.signed &&
          ["edit", "revoke"].includes(msg.type) &&
          (await handleEditOrRevoke(vendor, msg))
        ) {
          continue;
        }

        // Extract WhatsApp profile name
        const contactObj = value.contacts?.find((c) => c.wa_id === from);
        const profileName = contactObj?.profile?.name || null;

        // 🔹 Find or create lead
        const knownLead = await findLeadByNumber(vendor.id, from);
        const personName = getNewPersonName(knownLead, profileName);
        const lead = await prisma.lead.upsert({
          where: {
            vendorId_phoneNumber: {
              vendorId: vendor.id,
              phoneNumber: from,
            },
          },
          update: { 
            lastContactedAt: inboundAt,
            ...(personName && { whatsappName: personName }),
          },
          create: {
            vendorId: vendor.id,
            phoneNumber: from,
            whatsappOptIn: true,
            optInSource: "inbound",
            optInAt: inboundAt,
            whatsappName: personName,
          },
        });

        // A message saved late must not shorten a newer reply window
        const current =
          unit.isRetry &&
          (await prisma.conversation.findUnique({
            where: {
              vendorId_leadId: { vendorId: vendor.id, leadId: lead.id },
            },
            select: { sessionStartedAt: true },
          }));
        const isNewest =
          !current?.sessionStartedAt || current.sessionStartedAt <= inboundAt;

        // 🔹 Find or create conversation
        const conversation = await prisma.conversation.upsert({
          where: {
            vendorId_leadId: {
              vendorId: vendor.id,
              leadId: lead.id,
            },
          },
          update: isNewest
            ? {
                lastMessageAt: inboundAt,
                isOpen: true,

                // 🔥 THIS IS THE FIX
                sessionStartedAt: inboundAt,
                sessionExpiresAt,
              }
            : {},
          create: {
            vendorId: vendor.id,
            leadId: lead.id,
            channel: "whatsapp",
            isOpen: true,
            initiatedBy: "lead", // 🔥 Important: Customer initiated

            // 🔥 SOURCE OF TRUTH
            sessionStartedAt: inboundAt,
            sessionExpiresAt,
            lastMessageAt: inboundAt,
          },
        });

        // 🔹 Extract message text
        let content = "";
        if (msg.type === "text") {
          content = msg.text.body;
        } else if (msg.type === "button") {
          content = msg.button.text;
        } else if (msg.type === "interactive") {
          // Handle replies to List Messages or Button Messages
          const interactive = msg.interactive;
          if (interactive.type === "list_reply") {
            content = interactive.list_reply.title;
          } else if (interactive.type === "button_reply") {
            content = interactive.button_reply.title;
            // Also store ID if needed, but 'content' helps with workflow matching
          } else if (interactive.type === "nfm_reply") {
            content = interactive.nfm_reply.body || "Flow Response Submitted";
          } else {
            content = "[interactive]";
          }
        } else {
          content = getMessageText(msg);
        }

        const replyToWhatsappMessageId = msg.context?.id ?? null;

        // 🔹 Store inbound message
        const inboundMessage = await prisma.message.create({
          data: {
            vendorId: vendor.id,
            whatsappPhoneNumberId: vendor.whatsappPhoneNumberId,
            conversationId: conversation.id,
            direction: "inbound",
            channel: "whatsapp",
            messageType: msg.type,
            content,
            whatsappMessageId,
            replyToMessageId: replyToWhatsappMessageId,
            status: "received",
            inboundPayload: msg,
            ...(unit.isRetry ? { createdAt: inboundAt } : {}),
          },
        });

        // Handle Media download logic
        if (
          ["image", "video", "audio", "document", "sticker"].includes(msg.type)
        ) {
          try {
            const accessToken = decrypt(vendor.whatsappAccessToken);

            const mediaId = msg[msg.type].id;
            const caption = msg[msg.type].caption || null;

            const { buffer, mimeType, fileName } = await downloadWithRetry(
              mediaId,
              accessToken,
            );

            const extension =
              fileName?.split(".").pop() ||
              (mimeType === "application/pdf"
                ? "pdf"
                : mimeType.split("/")[1] || "bin");

            const mediaUrl = await uploadToS3({
              buffer,
              mimeType,
              vendorId: vendor.id,
              conversationId: conversation.id,
              extension,
            });

            await prisma.messageMedia.create({
              data: {
                messageId: inboundMessage.id,
                mediaType: msg.type,
                mimeType,
                mediaUrl,
                caption,
                fileName,
              },
            });
          } catch (err) {
            console.error("Inbound media processing failed:", err);
            // ❗ NEVER throw from webhook
          }
        }

        /* 🔥 EMIT INBOX UPDATE */
        try {
          const io = getIO();
          io.to(`vendor:${vendor.id}`).emit("inbox:update", {
            conversationId: conversation.id,
          });
        } catch { }

        /* 🔥 SAFE SOCKET EMIT (OPTIONAL) */
        try {
          const io = getIO();
          const fullMessage = await prisma.message.findUnique({
            where: { id: inboundMessage.id },
            include: { media: true },
          });

          console.log(
            "📤 Emitting message:new to conversation:",
            conversation.id,
          );
          console.log("📤 Message data:", {
            id: fullMessage.id,
            sender: "customer",
            text: fullMessage.media.length ? undefined : fullMessage.content,
          });

          io.to(`conversation:${conversation.id}`).emit("message:new", {
            id: fullMessage.id,
            whatsappMessageId: fullMessage.whatsappMessageId,
            sender: "customer",
            timestamp: fullMessage.createdAt.toISOString(),
            replyToMessageId: fullMessage.replyToMessageId,
            text: fullMessage.media.length ? undefined : fullMessage.content,
            messageType: fullMessage.messageType,
            mediaUrl: fullMessage.media[0]?.mediaUrl,
            mimeType: fullMessage.media[0]?.mimeType,
            caption: fullMessage.media[0]?.caption,
            notice: getMessageNotice(fullMessage),
          });
        } catch (socketErr) { }

        // ============================================
        // 🚀 WORKFLOW ENGINE INTEGRATION
        // ============================================
        try {
          // An automatic answer hours later would only confuse the customer
          const isTooLate = Date.now() - inboundAt.getTime() > CHATBOT_LIMIT_MS;

          // 1. Check if user is already in a workflow session
          const isSessionHandled =
            isTooLate ||
            (await handleWorkflowResponse(
              vendor.id,
              conversation.id,
              inboundMessage,
            ));

          if (!isSessionHandled) {
            // 2. If not, check if message triggers a NEW workflow
            // Content variable is already extracted above
            await checkAndStartWorkflow(vendor.id, conversation.id, content);
          }
        } catch (wfError) {
          console.error("Workflow Error:", wfError);
        }

        // Log successful message processing
        await logActivity({
          vendorId,
          conversationId: conversation.id,
          messageId: inboundMessage.id,
          phoneNumber,
          status: "received", // Consistent with ActivityLog
          event: "Received", // Operation
          category: lead.categoryId ? String(lead.categoryId) : null,
          payload: msg,
          direction: "inbound",
          responseCode: 200,
          processingMs: Date.now() - startTime,
          type: msg.type,
          whatsappBusinessId: wabaId,
          whatsappPhoneNumberId: phoneNumberId || vendor.whatsappPhoneNumberId,
        });

        // 📊 Billing: Track inbound message for analytics
        try {
          await trackMessage({
            vendorId: vendor.id,
            waMessageId: whatsappMessageId,
            phoneNumber: from,
            direction: "inbound",
            messageType: msg.type,
            status: "received",
          });
        } catch (billingErr) {
          console.error("⚠️ Billing trackMessage (inbound) error:", billingErr.message);
        }
      }
    }

    /* =====================================================
       2️⃣ HANDLE MESSAGE STATUS UPDATES
    ===================================================== */
    /* =====================================================
       2️⃣ HANDLE MESSAGE STATUS UPDATES
    ===================================================== */
    if (value.statuses?.length) {
      eventType = "status";
      direction = "outbound_status";

      for (const waStatus of value.statuses) {
        const whatsappMessageId = waStatus.id;
        const waState = waStatus.status; // sent | delivered | read | failed
        phoneNumber = waStatus.recipient_id;
        messageId = whatsappMessageId; // Always use WAMID

        // ─── 📊 BILLING: Track message & process conversation ───
        // MUST run before any `continue` — Meta sends conversation/pricing on "sent" status
        try {
          const convData = waStatus.conversation;
          const convId = convData?.id || null;
          const pricingData = waStatus.pricing;
          const pricingCategory = pricingData?.category?.toLowerCase() || null;
          const billable = pricingData?.billable !== false;

          // Track the message (idempotent upsert)
          await trackMessage({
            vendorId,
            waMessageId: whatsappMessageId,
            phoneNumber,
            direction: "outbound",
            messageType: null,
            status: waState,
            conversationId: convId,
            pricingCategory,
          });

          // Process conversation billing on first occurrence
          if (convId && pricingCategory) {
            await processConversationBilling({
              vendorId,
              conversationId: convId,
              category: pricingCategory,
              billable,
              country: vendor.country || "India",
            });
          }

          if (convId || pricingCategory) {
            console.log(
              `📊 [Billing] vendor=${vendorId} | msg=${whatsappMessageId} | ` +
              `status=${waState} | conv=${convId || "N/A"} | ` +
              `category=${pricingCategory || "N/A"}`
            );
          }
        } catch (billingErr) {
          console.error("⚠️ Billing processing error:", billingErr.message);
          // Never fail the webhook due to billing errors
        }

        // Log "sent" status
        if (waState === "sent") {
          await logActivity({
            vendorId,
            status: "sent",
            event: "Sent", // Operation name
            payload: waStatus,
            messageId: whatsappMessageId, // WAMID
            phoneNumber,
            direction: "outbound_status",
            processingMs: Date.now() - startTime,
            responseCode: 200,
            whatsappBusinessId: wabaId,
            whatsappPhoneNumberId:
              phoneNumberId || vendor.whatsappPhoneNumberId,
          });
          continue;
        }

        // 🛑 Ignore statuses we don't care about (anything other than sent, delivered, read, failed)
        if (!["delivered", "read", "failed"].includes(waState)) {
          continue; // Ignore
        }

        // 🔒 Only update messages that are already SENT or DELIVERED
        const messageToUpdate = await prisma.message.findFirst({
          where: { whatsappMessageId },
          select: { id: true, conversationId: true, messageType: true },
        });

        if (!messageToUpdate) {
          // Even if we don't find it in DB, we log the status update for visibility, using WAMID
          await logActivity({
            vendorId,
            status: waState === "failed" ? "failed" : waState,
            event: "Sent", // Keep event as "Sent" even for updates
            payload: waStatus,
            messageId: whatsappMessageId, // WAMID
            phoneNumber,
            direction: "outbound_status",
            processingMs: Date.now() - startTime,
            responseCode: 200,
            error:
              waState === "failed" && waStatus.errors?.length
                ? waStatus.errors[0].message
                : null,
            whatsappBusinessId: wabaId,
            whatsappPhoneNumberId:
              phoneNumberId || vendor.whatsappPhoneNumberId,
          });
          continue;
        }

        const updated = await prisma.message.updateMany({
          where: {
            whatsappMessageId,
            status: { in: ["sent", "delivered"] },
          },
          data: {
            status:
              waState === "read"
                ? "read"
                : waState === "delivered"
                  ? "delivered"
                  : "failed",
            errorCode: waStatus.errors?.[0]?.code?.toString() || null,
          },
        });

        // 📝 Log activity for status update - logic inside logActivity will handle upsert via WAMID
        const isActualError = waState === "failed" && waStatus.errors?.length;
        await logActivity({
          vendorId,
          conversationId: messageToUpdate.conversationId, // Pass context if known
          messageId: whatsappMessageId, // WAMID
          phoneNumber,
          status: waState === "failed" ? "failed" : waState,
          event: "Sent", // Keep event as "Sent" -> Status column will show "Delivered"/"Read"
          error: isActualError ? waStatus.errors[0]?.message : null,
          payload: waStatus,
          direction: "outbound_status",
          responseCode: 200,
          processingMs: Date.now() - startTime,
          // type can be inferred by logActivity via WAMID
          whatsappBusinessId: wabaId,
          whatsappPhoneNumberId: phoneNumberId || vendor.whatsappPhoneNumberId,
        });

        // ✅ Keep inbox ordering correct
        await prisma.conversation.update({
          where: { id: messageToUpdate.conversationId },
          data: { lastMessageAt: new Date() },
        });

        // 🔥 Realtime status update to UI
        try {
          const io = getIO();
          io.to(`conversation:${messageToUpdate.conversationId}`).emit(
            "message:status",
            {
              whatsappMessageId,
              status: waState,
              ...(waState === "failed"
                ? { notice: getFailureNotice(waStatus.errors?.[0]?.code) }
                : {}),
            },
          );
        } catch { }
      }
    }

    /* =====================================================
       3️⃣ HANDLE TEMPLATE APPROVAL EVENTS
    ===================================================== */
    if (value.message_template_status_update) {
      eventType = "template_status";
      direction = "inbound";

      const templateUpdate = value.message_template_status_update;
      const templateEvent = templateUpdate.event; // APPROVED | REJECTED | PENDING
      // const templateId = templateUpdate.message_template_id;

      let opEvent = "Template Update";
      let opStatus = "received";

      if (templateEvent === "APPROVED") {
        opEvent = "Template Created";
        opStatus = "created";
      } else if (templateEvent === "REJECTED") {
        opEvent = "Template Rejected";
        opStatus = "failed";
      } else if (templateEvent === "PENDING") {
        opEvent = "Template Pending";
        opStatus = "pending";
      } else {
        // Fallback for "created" or other events
        opEvent = templateEvent;
        opStatus = "received";
      }

      await logActivity({
        vendorId,
        type: "Template", // Proper casing
        status: opStatus,
        event: opEvent,
        payload: templateUpdate,
        responseCode: 200,
        processingMs: Date.now() - startTime,
        direction: "inbound",
        whatsappBusinessId: wabaId, // Usually present for template updates
        whatsappPhoneNumberId: phoneNumberId || vendor.whatsappPhoneNumberId,
      });
    }

    /* =====================================================
       3️⃣ HANDLE TEMPLATE APPROVAL EVENTS
    ===================================================== */
    if (value.message_template_status_update) {
      eventType = "template_status";
      direction = "inbound";

      const templateUpdate = value.message_template_status_update;
      const templateEvent = templateUpdate.event; // APPROVED | REJECTED | PENDING
      // const templateId = templateUpdate.message_template_id;

      let opEvent = "Template Update";
      let opStatus = "received";

      if (templateEvent === "APPROVED") {
        opEvent = "Template Created";
        opStatus = "created";
      } else if (templateEvent === "REJECTED") {
        opEvent = "Template Rejected";
        opStatus = "failed";
      } else if (templateEvent === "PENDING") {
        opEvent = "Template Pending";
        opStatus = "pending";
      } else {
        // Fallback for "created" or other events
        opEvent = templateEvent;
        opStatus = "received";
      }

      await logActivity({
        vendorId,
        type: "Template", // Proper casing
        status: opStatus,
        event: opEvent,
        payload: templateUpdate,
        responseCode: 200,
        processingMs: Date.now() - startTime,
        direction: "inbound",
      });
    }

    return undefined;
  } catch (err) {
    console.error("WhatsApp webhook error:", err);

    // Log the error
    await logActivity({
      vendorId,
      status: "error",
      event: "uncaught_error",
      payload: body,
      responseCode: 200,
      error: err.message || "Unknown error",
      processingMs: Date.now() - startTime,
      type: "webhook",
    });

    return "failed";
  }
}

export default router;
