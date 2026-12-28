/**
 * WhatsApp "coexistence": numbers that stay active in the WhatsApp Business
 * phone app while also being connected to Cloud API.
 *
 * Docs: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
 */
import crypto from "crypto";
import fetch from "node-fetch";
import prisma from "../prisma.js";
import { getIO } from "../socket.js";
import { decrypt } from "../utils/encryption.js";
import { findLeadByNumber } from "../utils/phoneNumber.js";
import { getNewPersonName } from "../utils/leadName.js";
import { uploadToS3 } from "./media.service.js";
import { downloadWhatsappMedia } from "./whatsappMedia.service.js";
import { logActivity } from "./activityLog.service.js";
import { getMessageNotice } from "./messageNotice.service.js";

const GRAPH_URL = "https://graph.facebook.com/v25.0";
const MEDIA_TYPES = ["image", "video", "audio", "document", "sticker"];
const WAITING_MEDIA_EVENT = "history_media_waiting";
const UNKNOWN_HISTORY_EVENT = "history_unrecognised";
const HIDDEN_TYPES = ["media_placeholder", "unsupported", "errors"];
const DATA_FIELDS = ["smb_message_echoes", "history", "smb_app_state_sync"];

const HISTORY_STATUS = {
  READ: "read",
  PLAYED: "read",
  DELIVERED: "delivered",
  SENT: "sent",
  PENDING: "sent",
  ERROR: "failed",
};

// WhatsApp's automatic replies come sooner, and don't mean someone read the chat
const AUTO_REPLY_MS = 5000;

const digits = (value) => String(value ?? "").replace(/\D/g, "");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ===============================
   ONBOARDING
=============================== */

/**
 * Meta's finish event for phone app numbers only carries the WABA ID, so look
 * the phone number up. Retries because a new number can take a moment to appear.
 */
export async function findBusinessAppPhoneNumberId(
  wabaId,
  token,
  { attempts = 3, delayMs = 2000 } = {},
) {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const resp = await fetch(
      `${GRAPH_URL}/${wabaId}/phone_numbers?fields=id,display_phone_number,is_on_biz_app,platform_type`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const data = await resp.json();

    if (resp.ok) {
      lastError = null;
      const appNumbers = (data.data || []).filter((n) => n.is_on_biz_app);
      if (appNumbers.length === 1) return { phoneNumberId: appNumbers[0].id };
      if (appNumbers.length > 1) {
        return {
          error:
            "This WhatsApp account has more than one phone app number, so we can't tell which one to connect.",
        };
      }
    } else {
      lastError = data;
    }

    if (attempt < attempts) await sleep(delayMs);
  }

  return {
    error: "Could not find the phone number on this WhatsApp account.",
    metaError: lastError,
  };
}

/**
 * Ask Meta to send the app's contacts and past chats. Each sync can run only
 * once per onboarding and must be requested within 24 hours. The data arrives
 * later through webhooks, so a failure here must not undo the connection.
 */
export async function requestBusinessAppSync(phoneNumberId, token) {
  for (const syncType of ["smb_app_state_sync", "history"]) {
    try {
      const resp = await fetch(`${GRAPH_URL}/${phoneNumberId}/smb_app_data`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          sync_type: syncType,
        }),
      });
      if (resp.ok) {
        console.log(`✅ [Coexistence] Requested ${syncType}`);
      } else {
        console.error(
          `❌ [Coexistence] ${syncType} request failed:`,
          JSON.stringify(await resp.json()),
        );
      }
    } catch (err) {
      console.error(`❌ [Coexistence] ${syncType} request failed:`, err.message);
    }
  }
}

/* ===============================
   WEBHOOK HELPERS
=============================== */

/** Split a webhook body into coexistence changes and a count of all changes. */
export function getCoexistenceChanges(body) {
  const changes = [];
  let total = 0;

  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      total++;
      const isRemoval =
        change.field === "account_update" &&
        change.value?.event === "PARTNER_REMOVED";
      if (DATA_FIELDS.includes(change.field) || isRemoval) {
        changes.push({ wabaId: entry.id, field: change.field, value: change.value || {} });
      }
    }
  }

  return { changes, total };
}

/** Check Meta's X-Hub-Signature-256 header against the raw request body. */
export function hasValidMetaSignature(rawBody, header, secret) {
  if (!rawBody || !header || !secret) return false;
  const expected = Buffer.from(
    `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`,
  );
  const received = Buffer.from(String(header));
  return (
    expected.length === received.length &&
    crypto.timingSafeEqual(expected, received)
  );
}

export function getMessageText(msg) {
  if (msg?.type === "text") return msg.text?.body ?? "";
  if (msg?.type === "button") return msg.button?.text ?? "[button]";
  if (msg?.type === "interactive") {
    return (
      msg.interactive?.list_reply?.title ||
      msg.interactive?.button_reply?.title ||
      msg.interactive?.body?.text ||
      "[interactive]"
    );
  }
  if (msg?.type === "media_placeholder") return "[media]";
  if (msg?.type === "edit" && msg.edit?.message) {
    const edited = msg.edit.message;
    return edited[edited.type]?.caption || getMessageText(edited);
  }
  if (msg?.type === "reaction") {
    return msg.reaction?.emoji ? `Reacted ${msg.reaction.emoji}` : "Removed a reaction";
  }
  if (msg?.type === "location" && msg.location) {
    const { name, address, latitude, longitude } = msg.location;
    return [
      `📍 ${name || "Location"}`,
      address,
      `https://maps.google.com/?q=${latitude},${longitude}`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (msg?.type === "contacts" && Array.isArray(msg.contacts)) {
    return msg.contacts
      .map((c) =>
        ["👤", c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" "),
      )
      .join("\n");
  }
  return `[${msg?.type || "unknown"} message]`;
}

/** Message text for the inbox, including rows saved before a type was supported. */
export function getDisplayContent(message) {
  const payload = message.inboundPayload || message.outboundPayload;
  return payload?.type && /^\[\w+ message\]$/.test(message.content || "")
    ? getMessageText(payload)
    : message.content;
}

function toDate(timestamp) {
  const date = new Date(Number(timestamp) * 1000);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function emitInboxUpdate(vendorId, conversationId) {
  try {
    getIO().to(`vendor:${vendorId}`).emit("inbox:update", { conversationId });
  } catch {
    // Realtime updates are best effort
  }
}

/**
 * The status to show. Meta rarely says whether a message sent from the phone
 * app was delivered, and a single tick would claim that it wasn't.
 */
export function getDisplayStatus(message) {
  const payload = message.outboundPayload;
  const isFromPhone =
    message.direction === "outbound" &&
    !!payload?.id &&
    payload.id === message.whatsappMessageId &&
    !payload.history_context; // Imported messages came with their status
  return isFromPhone && message.status === "sent" ? "unknown" : message.status;
}

/** Whoever replies from the phone has read the chat there. */
async function markReadBefore(conversationId, repliedAt) {
  await prisma.message.updateMany({
    where: {
      conversationId,
      direction: "inbound",
      status: { not: "read" },
      createdAt: { lte: new Date(repliedAt.getTime() - AUTO_REPLY_MS) },
    },
    data: { status: "read" },
  });
}

/** Use a delivery update that came before its message was saved. */
async function applyEarlyStatus(message) {
  const log = await prisma.activityLog.findFirst({
    where: {
      vendorId: message.vendorId,
      messageId: message.whatsappMessageId,
      direction: "outbound_status",
      status: { in: ["delivered", "read", "failed"] },
    },
    select: { status: true, payload: true },
  });
  if (!log) return message;

  const data = {
    status: log.status,
    errorCode: log.payload?.errors?.[0]?.code?.toString() || null,
  };
  // Only from "sent", in case a newer update was saved in the meantime
  const { count } = await prisma.message.updateMany({
    where: { id: message.id, status: "sent" },
    data,
  });
  return count ? { ...message, ...data } : message;
}

/** Refresh a message that is already open in someone's chat. */
async function emitMessageUpdated(messageId) {
  try {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      include: { media: true },
    });
    if (!message) return;
    const media = message.media?.[0];
    getIO()
      .to(`conversation:${message.conversationId}`)
      .emit("message:updated", {
        id: message.id,
        messageType: message.messageType,
        text: getDisplayContent(message),
        mediaUrl: media?.mediaUrl,
        mimeType: media?.mimeType,
        caption: media?.caption,
        notice: getMessageNotice(message),
      });
  } catch {
    // Realtime updates are best effort
  }
}

export async function downloadWithRetry(mediaId, token, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await downloadWhatsappMedia(mediaId, token);
    } catch (err) {
      if (attempt >= attempts) throw err;
      await sleep(attempt * 1000);
    }
  }
}

async function saveMedia(vendor, conversationId, messageId, msg) {
  const media = msg[msg.type];
  if (!MEDIA_TYPES.includes(msg.type) || !media?.id) return;

  try {
    const { buffer, mimeType, fileName } = await downloadWithRetry(
      media.id,
      decrypt(vendor.whatsappAccessToken),
    );
    const name = media.filename || fileName;
    const extension =
      (name?.includes(".") && name.split(".").pop()) ||
      mimeType.split(";")[0].split("/")[1] ||
      "bin";
    const mediaUrl = await uploadToS3({
      buffer,
      mimeType,
      vendorId: vendor.id,
      conversationId,
      extension,
    });
    await prisma.messageMedia.create({
      data: {
        messageId,
        mediaType: msg.type,
        mimeType,
        mediaUrl,
        caption: media.caption || null,
        fileName: name || null,
      },
    });
  } catch (err) {
    console.error("[Coexistence] Media download failed:", err.message);
  }
}

/**
 * Find or create the chat for a customer number. New leads are created without
 * marketing opt-in: having chatted from the phone is not consent to campaigns.
 * The 24-hour reply window is left alone because app messages don't open it.
 */
async function getConversation(vendor, phoneNumber, lastMessageAt, initiatedBy) {
  await findLeadByNumber(vendor.id, phoneNumber); // Corrects a short number
  const lead = await prisma.lead.upsert({
    where: { vendorId_phoneNumber: { vendorId: vendor.id, phoneNumber } },
    update: {},
    create: {
      vendorId: vendor.id,
      phoneNumber,
      whatsappOptIn: false,
      optInSource: "whatsapp_business_app",
    },
  });

  const conversation = await prisma.conversation.upsert({
    where: { vendorId_leadId: { vendorId: vendor.id, leadId: lead.id } },
    update: {},
    create: {
      vendorId: vendor.id,
      leadId: lead.id,
      channel: "whatsapp",
      isOpen: true,
      initiatedBy,
      lastMessageAt,
    },
  });

  // Old history must not push a chat back down the inbox
  if (!conversation.lastMessageAt || conversation.lastMessageAt < lastMessageAt) {
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt },
    });
  }

  return conversation;
}

/**
 * Update a stored message, found by Meta's ID, when Meta sends a more complete
 * copy: a history
 * placeholder, a message that was first unavailable, or a failed download.
 * Returns false if there was nothing to fill in.
 */
export async function fillInMessage(vendor, existing, msg) {
  if (HIDDEN_TYPES.includes(msg.type)) return false; // Never replace with less

  const stored = await prisma.message.findUnique({
    where: { id: existing.id },
    include: { media: true },
  });
  if (!stored) return false;

  const payloadField =
    stored.direction === "outbound" ? "outboundPayload" : "inboundPayload";
  const payload = stored[payloadField];
  const text = getMessageText(msg);

  const wasHidden = HIDDEN_TYPES.includes(stored.messageType);
  const needsFile = MEDIA_TYPES.includes(msg.type) && !stored.media?.length;
  const lacksFile = needsFile && stored.messageType === msg.type;
  // Still exactly what Meta sent before: not written in GPSERP, edited or deleted
  const isMetaCopy =
    payload?.id === msg.id &&
    payload.type === stored.messageType &&
    stored.content === getMessageText(payload);
  const hasNewText = stored.content !== text && !/^\[\w+ message\]$/.test(text);
  if (!wasHidden && !lacksFile && !(isMetaCopy && hasNewText)) return false;

  const historyContext = payload?.history_context;
  await prisma.message.update({
    where: { id: existing.id },
    data: {
      messageType: msg.type,
      content: text,
      // Keep the marker that shows this message was imported
      [payloadField]: historyContext
        ? { ...msg, history_context: historyContext }
        : msg,
    },
  });
  if (needsFile) await saveMedia(vendor, existing.conversationId, existing.id, msg);
  await emitMessageUpdated(existing.id);
  emitInboxUpdate(vendor.id, existing.conversationId);
  return true;
}

/** Store a message once. Returns null if it was already stored. */
async function storeMessage({ vendor, conversation, msg, direction, status }) {
  const existing = await prisma.message.findFirst({
    where: { vendorId: vendor.id, whatsappMessageId: msg.id },
    select: { id: true, conversationId: true, messageType: true },
  });

  if (existing) {
    await fillInMessage(vendor, existing, msg);
    // Delivery only moves forward: sent, delivered, read
    const earlier = ["sent", "delivered", "read"].slice(
      0,
      Math.max(0, ["sent", "delivered", "read"].indexOf(status)),
    );
    if (direction === "outbound" && earlier.length) {
      await prisma.message.updateMany({
        where: { id: existing.id, status: { in: earlier } },
        data: { status },
      });
    }
    return null;
  }

  const message = await prisma.message.create({
    data: {
      vendorId: vendor.id,
      whatsappPhoneNumberId: vendor.whatsappPhoneNumberId,
      conversationId: conversation.id,
      direction,
      channel: "whatsapp",
      messageType: msg.type,
      content: getMessageText(msg),
      whatsappMessageId: msg.id,
      replyToMessageId: msg.context?.id ?? null,
      status,
      createdAt: toDate(msg.timestamp),
      ...(direction === "inbound"
        ? { inboundPayload: msg }
        : { outboundPayload: msg }),
    },
  });
  await saveMedia(vendor, conversation.id, message.id, msg);
  return message;
}

/* ===============================
   WEBHOOK HANDLERS
=============================== */

/** Messages the business sent from the phone app. */
async function handleEchoes(vendor, value) {
  for (const msg of value.message_echoes || []) {
    try {
      if (msg.type === "edit" || msg.type === "revoke") {
        const isApplied = await handleEditOrRevoke(vendor, msg);
        // An edit without its original is stored: it has the final text
        if (isApplied || msg.type === "revoke") continue;
      }

      const customer = digits(msg.to);
      if (!customer) {
        console.warn("[Coexistence] Skipped echo without a phone number:", msg.id);
        continue;
      }

      const conversation = await getConversation(
        vendor,
        customer,
        toDate(msg.timestamp),
        "vendor",
      );
      const saved = await storeMessage({
        vendor,
        conversation,
        msg,
        direction: "outbound",
        status: "sent",
      });
      if (!saved) continue;
      const stored = await applyEarlyStatus(saved);
      await markReadBefore(conversation.id, stored.createdAt);

      const media = await prisma.messageMedia.findFirst({
        where: { messageId: stored.id },
      });
      try {
        getIO()
          .to(`conversation:${conversation.id}`)
          .emit("message:new", {
            id: stored.id,
            whatsappMessageId: stored.whatsappMessageId,
            sender: "executive",
            timestamp: stored.createdAt.toISOString(),
            status: getDisplayStatus(stored),
            replyToMessageId: stored.replyToMessageId,
            text: media ? undefined : stored.content,
            messageType: stored.messageType,
            mediaUrl: media?.mediaUrl,
            mimeType: media?.mimeType,
            caption: media?.caption,
            notice: getMessageNotice({ ...stored, media: media ? [media] : [] }),
          });
      } catch {
        // Realtime updates are best effort
      }
      emitInboxUpdate(vendor.id, conversation.id);
    } catch (err) {
      console.error(`[Coexistence] Echo ${msg.id} failed:`, err.message);
    }
  }
}

/** Returns false when the message it changes isn't stored here. */
export async function handleEditOrRevoke(vendor, msg) {
  const originalId = msg[msg.type]?.original_message_id;
  if (!originalId) return false;

  const original = await prisma.message.findFirst({
    where: { vendorId: vendor.id, whatsappMessageId: originalId },
    select: { id: true, conversationId: true },
  });
  if (!original) return false;

  if (msg.type === "revoke") {
    await prisma.messageMedia.deleteMany({ where: { messageId: original.id } });
    await prisma.message.update({
      where: { id: original.id },
      data: { messageType: "text", content: "[message deleted]" },
    });
  } else {
    const edited = msg.edit.message;
    const caption = edited?.[edited?.type]?.caption;
    if (MEDIA_TYPES.includes(edited?.type)) {
      await prisma.messageMedia.updateMany({
        where: { messageId: original.id },
        data: { caption: caption || null },
      });
    } else if (edited) {
      await prisma.message.update({
        where: { id: original.id },
        data: { content: getMessageText(edited) },
      });
    }
  }
  await emitMessageUpdated(original.id);
  emitInboxUpdate(vendor.id, original.conversationId);
  return true;
}

/**
 * Photos and files from past chats. Meta sends each one in its own webhook,
 * outside value.history, and it can arrive before the chat it belongs to.
 * Files from customers are in value.messages; files the business sent are in
 * value.message_echoes.
 */
async function handleHistoryMedia(vendor, value, businessNumber) {
  let saved = 0;
  let waiting = 0;

  const items = [
    ...(value.messages || []).map((msg) => ({
      msg,
      outbound: digits(msg.from) === businessNumber,
    })),
    ...(value.message_echoes || []).map((msg) => ({ msg, outbound: true })),
  ];

  for (const { msg, outbound } of items) {
    try {
      if (msg.type === "edit" || msg.type === "revoke") {
        await handleEditOrRevoke(vendor, msg);
        continue;
      }

      const existing = await prisma.message.findFirst({
        where: { vendorId: vendor.id, whatsappMessageId: msg.id },
        select: { id: true, conversationId: true, messageType: true },
      });
      if (existing) {
        if (await fillInMessage(vendor, existing, msg)) saved++;
        continue;
      }

      const customer = digits(outbound ? msg.to : msg.from);
      if (!customer) {
        // Sent by the business, so we only learn the chat from its placeholder
        await prisma.activityLog.create({
          data: {
            vendorId: null,
            type: "webhook",
            status: "received",
            event: WAITING_MEDIA_EVENT,
            messageId: msg.id,
            payload: { vendorId: vendor.id, msg },
          },
        });
        waiting++;
        continue;
      }

      const conversation = await getConversation(
        vendor,
        customer,
        toDate(msg.timestamp),
        outbound ? "vendor" : "lead",
      );
      await storeMessage({
        vendor,
        conversation,
        // Marks it as imported, like the messages in value.history
        msg: { ...msg, history_context: msg.history_context || {} },
        direction: outbound ? "outbound" : "inbound",
        status: outbound ? "sent" : "read",
      });
      emitInboxUpdate(vendor.id, conversation.id);
      saved++;
    } catch (err) {
      console.error(`[Coexistence] History media ${msg.id} failed:`, err.message);
    }
  }

  console.log(
    `🖼️ [Coexistence] History media: ${saved} saved, ${waiting} waiting, ${items.length} received`,
  );
}

/** Attach media that arrived before this placeholder. */
async function applyWaitingMedia(vendor, message) {
  const rows = await prisma.activityLog.findMany({
    where: { event: WAITING_MEDIA_EVENT, messageId: message.whatsappMessageId },
  });
  // Meta can send the same webhook twice, so there may be more than one
  const own = rows.filter((r) => r.payload?.vendorId === vendor.id);
  if (!own.length) return;
  await fillInMessage(vendor, message, own[0].payload.msg);
  await prisma.activityLog.deleteMany({
    where: { id: { in: own.map((r) => r.id) } },
  });
}

/**
 * Meta sends history only once per connection, so keep anything we can't read.
 * It can then be imported later without the business having to reconnect.
 */
async function keepUnknownHistory(vendor, value) {
  console.warn(
    "⚠️ [Coexistence] Unrecognised history webhook, saved. Keys:",
    Object.keys(value).join(", "),
  );
  await prisma.activityLog.create({
    data: {
      vendorId: null,
      type: "webhook",
      status: "received",
      event: UNKNOWN_HISTORY_EVENT,
      payload: { vendorId: vendor.id, value },
    },
  });
}

/** Past chats from the phone app. Arrives in several chunks. */
async function handleHistory(vendor, value) {
  const businessNumber = digits(
    value.metadata?.display_phone_number || vendor.whatsappDisplayPhoneNumber,
  );
  const hasMedia = value.messages?.length || value.message_echoes?.length;
  if (hasMedia) await handleHistoryMedia(vendor, value, businessNumber);
  if (!value.history) {
    if (!hasMedia) await keepUnknownHistory(vendor, value);
    return;
  }

  let stored = 0;
  let known = 0;
  let skipped = 0;

  for (const chunk of value.history || []) {
    if (chunk.errors?.length) {
      console.warn(
        "[Coexistence] History not shared:",
        JSON.stringify(chunk.errors),
      );
      continue;
    }

    for (const thread of chunk.threads || []) {
      const customer = digits(thread.context?.wa_id || thread.id);
      const messages = thread.messages || [];
      if (!customer || !messages.length) {
        skipped += messages.length;
        continue;
      }

      try {
        const sorted = [...messages].sort(
          (a, b) => Number(a.timestamp) - Number(b.timestamp),
        );
        const isOutbound = (m) => digits(m.from) === businessNumber;
        const conversation = await getConversation(
          vendor,
          customer,
          toDate(sorted[sorted.length - 1].timestamp),
          isOutbound(sorted[0]) ? "vendor" : "lead",
        );

        for (const msg of sorted) {
          const outbound = isOutbound(msg);
          // An edit without its original is stored: it has the final text
          if (
            ["edit", "revoke"].includes(msg.type) &&
            (await handleEditOrRevoke(vendor, msg))
          ) {
            known++;
            continue;
          }
          const message = await storeMessage({
            vendor,
            conversation,
            msg,
            direction: outbound ? "outbound" : "inbound",
            // Old customer messages are stored as read so they don't all show as unread
            status: outbound
              ? HISTORY_STATUS[msg.history_context?.status?.toUpperCase()] || "sent"
              : "read",
          });
          if (message) stored++;
          else known++;
          if (message?.messageType === "media_placeholder") {
            await applyWaitingMedia(vendor, message);
          }
        }
        emitInboxUpdate(vendor.id, conversation.id);
      } catch (err) {
        console.error("[Coexistence] History thread failed:", err.message);
      }
    }
  }

  console.log(
    `📚 [Coexistence] History: ${stored} stored, ${known} already here, ${skipped} skipped`,
  );
}

/**
 * Contacts from the phone app. Only names chats we already have: the phone's
 * address book can hold personal contacts, which shouldn't become leads.
 */
async function handleContacts(vendor, value) {
  for (const item of value.state_sync || []) {
    const phoneNumber = digits(item.contact?.phone_number);
    const name = item.contact?.full_name || item.contact?.first_name;
    if (item.type !== "contact" || item.action !== "add" || !phoneNumber || !name) {
      continue;
    }
    const lead = await findLeadByNumber(vendor.id, phoneNumber);
    const personName = lead && getNewPersonName(lead, name);
    if (personName) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: { whatsappName: personName },
      });
    }
  }
}

/** The business disconnected the number from inside the phone app. */
async function handlePartnerRemoved(wabaId, value) {
  const id = value.waba_info?.waba_id || wabaId;
  if (!id) return;
  const { count } = await prisma.vendor.updateMany({
    where: { whatsappBusinessId: id },
    data: {
      whatsappStatus: "error",
      whatsappLastError:
        "WhatsApp was disconnected from GPSERP. Please connect it again from Setup.",
    },
  });
  console.warn(`⚠️ [Coexistence] WABA ${id} disconnected (${count} vendor)`);
}

// History is handled one webhook at a time per account. Meta sends many at once,
// and media must not race the chat it belongs to.
const historyQueues = new Map();

export async function processCoexistenceChanges(changes) {
  const history = changes.filter((c) => c.field === "history");
  const others = changes.filter((c) => c.field !== "history");
  const work = [handleChanges(others)];

  for (const change of history) {
    const previous = historyQueues.get(change.wabaId) || Promise.resolve();
    const next = previous.then(() => handleChanges([change]));
    // Keeps the queue going if one webhook fails
    const settled = next.catch(() => {});
    historyQueues.set(change.wabaId, settled);
    settled.then(() => {
      if (historyQueues.get(change.wabaId) === settled) {
        historyQueues.delete(change.wabaId);
      }
    });
    work.push(next);
  }

  const outcomes = await Promise.all(work);
  return outcomes.find(Boolean);
}

/** Returns "ignored" for data we don't keep, "failed" when it wasn't handled. */
async function handleChanges(changes) {
  let outcome;
  for (const { wabaId, field, value } of changes) {
    const startTime = Date.now();
    let vendor = null;
    try {
      if (field === "account_update") {
        await handlePartnerRemoved(wabaId, value);
        continue;
      }

      const phoneNumberId = value.metadata?.phone_number_id;
      vendor = await prisma.vendor.findFirst({
        where: phoneNumberId
          ? { whatsappPhoneNumberId: phoneNumberId }
          : { whatsappBusinessId: wabaId },
      });
      if (!vendor) {
        console.warn(`[Coexistence] No vendor for ${field} (WABA ${wabaId})`);
        outcome = "failed"; // It may still be connecting
        continue;
      }

      // Same rule as inbound messages: expired subscriptions receive nothing
      if (vendor.subscriptionEnd && vendor.subscriptionEnd <= new Date()) {
        outcome ||= "ignored";
        continue;
      }

      if (field === "smb_message_echoes") await handleEchoes(vendor, value);
      else if (field === "history") await handleHistory(vendor, value);
      else await handleContacts(vendor, value);
    } catch (err) {
      outcome = "failed";
      console.error(`❌ [Coexistence] ${field} failed:`, err);
      // The payload is left out on purpose: it can hold whole chat histories
      await logActivity({
        vendorId: vendor?.id ?? null,
        status: "error",
        event: field,
        error: err.message,
        responseCode: 200,
        processingMs: Date.now() - startTime,
        type: "webhook",
      });
    }
  }
}
