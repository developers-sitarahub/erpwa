import prisma from "../prisma.js";
import { getIO } from "../socket.js";
import { decrypt } from "../utils/encryption.js";
import { uploadMediaToWhatsApp } from "../utils/whatsappMediaUpload.js";
import { getMessageNotice } from "./messageNotice.service.js";
import { addTemplateDetails } from "./templateMessage.service.js";
import { getDisplayContent } from "./whatsappCoexistence.service.js";

// The same number of chats as WhatsApp allows
const MAX_CHATS = 5;
const MAX_MESSAGES = 30;
const MAX_TEXT = 4096;
const MAX_CAPTION = 1024;
const CAPTION_TYPES = ["image", "video", "document"];
const PLACEHOLDER = /^\[[^\]]*\]$/;

const fail = (status, message) =>
  Object.assign(new Error(message), { status });

/** Whether a message was forwarded, by the customer or from the inbox. */
export function isForwarded(message) {
  const context = message.inboundPayload?.context;
  return !!(
    context?.forwarded ||
    context?.frequently_forwarded ||
    message.outboundPayload?.forwarded
  );
}

/** What a message contains, without its buttons, as WhatsApp forwards it. */
function getContent(message) {
  if (getMessageNotice(message)?.kind === "hidden") return null;

  const { inboundPayload: inbound, outboundPayload: outbound, template } = message;
  if (inbound?.type === "location" && inbound.location) {
    const { latitude, longitude, name, address } = inbound.location;
    return {
      type: "location",
      body: { latitude, longitude, name, address },
      text: getDisplayContent(message),
    };
  }
  if (inbound?.type === "contacts" && inbound.contacts?.length) {
    return {
      type: "contacts",
      body: inbound.contacts,
      text: getDisplayContent(message),
    };
  }

  const content = getDisplayContent(message)?.trim() || "";
  const text =
    (PLACEHOLDER.test(content) ? "" : content) || template?.body?.text || "";

  const saved = message.media?.[0];
  if (saved) {
    return {
      type: saved.mediaType,
      mediaUrl: saved.mediaUrl,
      mimeType: saved.mimeType,
      fileName: saved.fileName,
      isVoice: !!(inbound?.audio?.voice || outbound?.voice),
      text: saved.caption || text,
    };
  }

  const header = template?.header;
  if (header?.mediaUrl) {
    return { type: header.type.toLowerCase(), mediaUrl: header.mediaUrl, text };
  }
  if (outbound?.image?.link) {
    return { type: "image", link: outbound.image.link, text };
  }

  const fullText = [header?.text && `*${header.text}*`, text]
    .filter(Boolean)
    .join("\n");
  return fullText ? { type: "text", text: fullText } : null;
}

/** Turns content into WhatsApp messages. Files are uploaded once for all chats. */
async function prepare(content, { accessToken, phoneNumberId }) {
  const { type, text } = content;
  if (type === "text") {
    return [{ ...content, body: { body: text.slice(0, MAX_TEXT) } }];
  }
  if (content.body) return [content];

  let file = { link: content.link };
  let mimeType = content.mimeType || "image/jpeg";
  if (content.mediaUrl) {
    const res = await fetch(content.mediaUrl);
    if (!res.ok) throw fail(502, "Couldn't open a file to forward it.");
    mimeType =
      content.mimeType ||
      res.headers.get("content-type") ||
      "application/octet-stream";
    const id = await uploadMediaToWhatsApp({
      buffer: Buffer.from(await res.arrayBuffer()),
      mimeType,
      accessToken,
      phoneNumberId,
    }).catch(() => {
      throw fail(502, "WhatsApp didn't accept a file. Please try again.");
    });
    file = { id };
  }

  const hasCaption =
    CAPTION_TYPES.includes(type) && !!text && text.length <= MAX_CAPTION;
  const media = {
    ...content,
    mimeType,
    text: hasCaption ? text : "",
    body: {
      ...file,
      ...(hasCaption && { caption: text }),
      ...(type === "document" && {
        filename: content.fileName || content.mediaUrl.split("/").pop(),
      }),
      ...(content.isVoice && { voice: true }),
    },
  };
  // Text that can't be a caption follows as its own message
  return text && !hasCaption
    ? [media, { type: "text", text, body: { body: text.slice(0, MAX_TEXT) } }]
    : [media];
}

function getBlockedReason(conversation) {
  if (!conversation) return "Chat not found.";
  if (conversation.lead.blockedAt) return "This contact is blocked.";
  if (!conversation.isOpen) return "This chat is closed.";
  if (!(conversation.sessionExpiresAt > new Date())) {
    return "The 24-hour window is closed. Send a template first.";
  }
  return null;
}

async function send(item, conversation, user, { accessToken, phoneNumberId }) {
  const { type, body, text, mediaUrl, link, mimeType, fileName } = item;
  const res = await fetch(
    `https://graph.facebook.com/v25.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: conversation.lead.phoneNumber,
        type,
        [type]: body,
      }),
    },
  );
  const data = await res.json();
  const whatsappMessageId = data.messages?.[0]?.id;
  if (!res.ok || !whatsappMessageId) {
    console.error("Forward failed:", JSON.stringify(data.error || data));
    throw new Error("WhatsApp couldn't send this message.");
  }

  const url = mediaUrl || link;
  const message = await prisma.message.create({
    data: {
      vendorId: conversation.vendorId,
      whatsappPhoneNumberId: phoneNumberId,
      conversationId: conversation.id,
      senderId: user.id,
      direction: "outbound",
      channel: "whatsapp",
      messageType: type,
      content: url ? `[${type} message]` : text,
      whatsappMessageId,
      status: "sent",
      outboundPayload: {
        ...data,
        forwarded: !item.isNote,
        ...(item.isVoice && { voice: true }),
      },
      ...(url && {
        media: {
          create: {
            mediaType: type,
            mimeType,
            mediaUrl: url,
            fileName,
            caption: text || null,
          },
        },
      }),
    },
  });

  try {
    getIO()
      .to(`conversation:${conversation.id}`)
      .emit("message:new", {
        id: message.id,
        whatsappMessageId,
        sender: "executive",
        timestamp: message.createdAt.toISOString(),
        status: "sent",
        messageType: type,
        isForwarded: !item.isNote,
        ...(url
          ? { mediaUrl: url, mimeType, caption: text || undefined }
          : { text }),
      });
  } catch {
    // Realtime updates are best effort
  }
}

const isIdList = (value) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((id) => typeof id === "string");

/**
 * Forwards messages to other chats, in their original order, followed by an
 * optional note. Returns one { conversationId, error } per chat.
 */
export async function forwardMessages({
  user,
  messageIds,
  conversationIds,
  text,
}) {
  if (!isIdList(messageIds) || !isIdList(conversationIds)) {
    throw fail(400, "Choose at least one message and one chat.");
  }
  const chatIds = [...new Set(conversationIds)];
  if (chatIds.length > MAX_CHATS) {
    throw fail(400, `You can forward to up to ${MAX_CHATS} chats at once.`);
  }
  if (messageIds.length > MAX_MESSAGES) {
    throw fail(400, `You can forward up to ${MAX_MESSAGES} messages at once.`);
  }
  const note = typeof text === "string" ? text.trim() : "";
  if (note.length > MAX_TEXT) throw fail(400, "Your message is too long.");

  // Sales persons can only use chats of their own leads
  const { vendorId } = user;
  const ownLead = user.role === "sales" && { lead: { salesPersonId: user.id } };

  const [vendor, messages, conversations] = await Promise.all([
    prisma.vendor.findUnique({ where: { id: vendorId } }),
    prisma.message.findMany({
      where: {
        id: { in: messageIds },
        vendorId,
        ...(ownLead && { conversation: ownLead }),
      },
      orderBy: { createdAt: "asc" },
      include: { media: true },
    }),
    prisma.conversation.findMany({
      where: { id: { in: chatIds }, vendorId, ...ownLead },
      include: { lead: true },
    }),
  ]);
  if (!vendor?.whatsappAccessToken || !vendor.whatsappPhoneNumberId) {
    throw fail(400, "WhatsApp isn't connected.");
  }
  if (messages.length !== new Set(messageIds).size) {
    throw fail(404, "A message was deleted. Please select again.");
  }

  const contents = (await addTemplateDetails(messages)).map(getContent);
  if (contents.includes(null)) {
    throw fail(422, "One of these messages can't be forwarded.");
  }

  const targets = chatIds.map((conversationId) => {
    const conversation = conversations.find((c) => c.id === conversationId);
    return {
      conversationId,
      conversation,
      error: getBlockedReason(conversation),
    };
  });

  if (targets.some((target) => !target.error)) {
    const config = {
      accessToken: decrypt(vendor.whatsappAccessToken),
      phoneNumberId: vendor.whatsappPhoneNumberId,
    };
    // One file at a time keeps memory low. Nothing is sent if one fails.
    const items = [];
    for (const content of contents) {
      items.push(...(await prepare(content, config)));
    }
    if (note) {
      items.push({ type: "text", text: note, body: { body: note }, isNote: true });
    }

    await Promise.all(
      targets
        .filter((target) => !target.error)
        .map(async (target) => {
          let sent = 0;
          try {
            for (const item of items) {
              await send(item, target.conversation, user, config);
              sent++;
            }
          } catch (err) {
            console.error("Forward stopped:", err.message);
            target.error = sent
              ? `Only ${sent} of ${items.length} messages were sent.`
              : "WhatsApp couldn't send this message.";
          }
          if (!sent) return;
          await prisma.conversation.update({
            where: { id: target.conversationId },
            data: { lastMessageAt: new Date() },
          });
          try {
            getIO().to(`vendor:${vendorId}`).emit("inbox:update", {
              conversationId: target.conversationId,
            });
          } catch {
            // Realtime updates are best effort
          }
        }),
    );
  }

  return targets.map(({ conversationId, error }) => ({ conversationId, error }));
}
