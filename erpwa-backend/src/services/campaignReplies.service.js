import prisma from "../prisma.js";
import { realName } from "../utils/leadName.js";
import { MISSING_COUNTRY_CODE } from "../utils/phoneNumber.js";
import {
  getButtonMeaning,
  getTextMeaning,
  isAutoReply,
} from "../utils/replyMeaning.js";
import { getDisplayContent } from "./whatsappCoexistence.service.js";

/** Templates sent from the Templates page, outside any campaign. */
const DIRECT = "direct";
// Without a quoted message, a later reply is probably about something else
const REPLY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REACHED = ["sent", "delivered", "read"];
const INVALID_NUMBER = ["131026", MISSING_COUNTRY_CODE];
const NOT_A_REPLY = ["errors", "unsupported", "revoke", "edit"];
const IGNORED_TEXT = ["[message deleted]", "Removed a reaction"];

const getSends = (vendorId) => prisma.$queryRaw`
  SELECT id, "campaignId", "conversationId", "senderId", "whatsappMessageId",
         status, "errorCode", "createdAt",
         CASE WHEN "campaignId" IS NULL
           THEN "outboundPayload"->'template'->'buttons' END AS buttons
  FROM "Message"
  WHERE "vendorId" = ${vendorId}
    AND direction = 'outbound'
    AND "deletedAt" IS NULL
    AND ("campaignId" IS NOT NULL OR "outboundPayload"->>'templateId' IS NOT NULL)
  ORDER BY "createdAt"`;

const isButton = (message) =>
  message.messageType === "button" ||
  Boolean(message.inboundPayload?.button) ||
  ["button_reply", "list_reply"].includes(message.inboundPayload?.interactive?.type);

/** The campaign message a reply answers and whether it quotes it, or null. */
function findSend(message, sends, sendByWamid) {
  const quotedId =
    message.replyToMessageId || message.inboundPayload?.reaction?.message_id;
  const quoted = quotedId && sendByWamid.get(quotedId);
  if (quoted) return { send: quoted, isQuoted: true };

  const sentAt = message.createdAt.getTime();
  const latest = sends.findLast((send) => send.createdAt.getTime() <= sentAt);
  return latest && sentAt - latest.createdAt.getTime() <= REPLY_WINDOW_MS
    ? { send: latest, isQuoted: false }
    : null;
}

/** What one person's replies to one campaign add up to. */
function readReplies(replies, buttonLabels) {
  const result = { kind: null, answer: null, text: null, repliedAt: null };
  for (const { message, send, isQuoted } of replies) {
    const text = (getDisplayContent(message) || "").trim();
    if (!text || IGNORED_TEXT.includes(text)) continue;

    // Some phones send a button tap as ordinary text
    const labels = send.buttons?.map((b) => b.text) || buttonLabels;
    const label = labels.find((b) => b?.toLowerCase() === text.toLowerCase());
    // Taps on a chatbot's buttons are not answers to the campaign
    const tapped = Boolean(label) || (isQuoted && isButton(message));
    if (!tapped && !message.replyToMessageId && isAutoReply(text, message.createdAt - send.createdAt)) {
      result.kind ||= "auto";
      continue;
    }

    if (tapped) result.answer = label || text;
    const meaning = tapped ? getButtonMeaning(text) : getTextMeaning(text);
    // A question after a "Yes" doesn't make the "Yes" any weaker
    if (meaning && !(meaning === "maybe" && result.kind === "yes")) {
      Object.assign(result, { kind: meaning, text, repliedAt: message.createdAt });
    } else if (!result.kind || result.kind === "auto") {
      result.kind = "other";
    }
  }
  return result;
}

/** Why someone who didn't reply is in the list. */
function getSilentKind(sends) {
  if (sends.some((send) => REACHED.includes(send.status))) return "none";
  if (sends.some((send) => send.status === "queued" || send.status === "processing")) {
    return "waiting";
  }
  return sends.some((send) => INVALID_NUMBER.includes(send.errorCode))
    ? "invalid"
    : "failed";
}

/**
 * Replies to every campaign. Everyone is counted, but contact details are only
 * returned for a "yes" or a "maybe" (someone who typed an interested reply).
 */
export async function getCampaignReplies(user) {
  const { vendorId } = user;
  const isSales = user.role === "sales";
  const [campaigns, sends] = await Promise.all([
    prisma.campaign.findMany({
      where: { vendorId, ...(isSales && { createdBy: user.id }) },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        createdAt: true,
        template: {
          select: {
            buttons: {
              where: { type: "QUICK_REPLY" },
              orderBy: { position: "asc" },
              select: { text: true },
            },
          },
        },
      },
    }),
    getSends(vendorId),
  ]);
  if (!sends.length) return { campaigns: [], people: [] };

  const messages = await prisma.message.findMany({
    where: {
      vendorId,
      direction: "inbound",
      deletedAt: null,
      createdAt: { gte: sends[0].createdAt },
      messageType: { notIn: NOT_A_REPLY },
    },
    orderBy: { createdAt: "asc" },
    select: {
      conversationId: true,
      messageType: true,
      content: true,
      inboundPayload: true,
      replyToMessageId: true,
      createdAt: true,
    },
  });

  const sendByWamid = new Map();
  const reachedByChat = new Map();
  // campaign id → conversation id → { sends, replies }
  const groups = new Map();
  for (const send of sends) {
    if (send.whatsappMessageId) sendByWamid.set(send.whatsappMessageId, send);
    if (REACHED.includes(send.status)) {
      if (!reachedByChat.has(send.conversationId)) reachedByChat.set(send.conversationId, []);
      reachedByChat.get(send.conversationId).push(send);
    }
    // Staff only see their own campaigns and templates
    if (isSales && !send.campaignId && send.senderId !== user.id) continue;
    const campaignId = send.campaignId || DIRECT;
    if (!groups.has(campaignId)) groups.set(campaignId, new Map());
    const chats = groups.get(campaignId);
    if (!chats.has(send.conversationId)) {
      chats.set(send.conversationId, { sends: [], replies: [] });
    }
    chats.get(send.conversationId).sends.push(send);
  }

  for (const message of messages) {
    const match = findSend(
      message,
      reachedByChat.get(message.conversationId) || [],
      sendByWamid,
    );
    if (!match) continue;
    groups
      .get(match.send.campaignId || DIRECT)
      ?.get(message.conversationId)
      ?.replies.push({ message, ...match });
  }

  const people = [];
  const rows = [...campaigns, { id: DIRECT, name: "Sent without a campaign" }]
    .filter(({ id }) => groups.has(id))
    .map((campaign) => {
      const buttonLabels = campaign.template?.buttons.map((b) => b.text) || [];
      const answers = new Map(buttonLabels.map((label) => [label, 0]));
      const counts = {};
      const chats = groups.get(campaign.id);

      for (const [conversationId, chat] of chats) {
        const reply = readReplies(chat.replies, buttonLabels);
        const kind = reply.kind || getSilentKind(chat.sends);
        counts[kind] = (counts[kind] || 0) + 1;
        if (reply.answer) {
          answers.set(reply.answer, (answers.get(reply.answer) || 0) + 1);
        }
        if (kind === "yes" || kind === "maybe") {
          people.push({
            campaignId: campaign.id,
            conversationId,
            kind,
            text: reply.text,
            repliedAt: reply.repliedAt,
          });
        }
      }

      return {
        id: campaign.id,
        name: campaign.name || "Untitled campaign",
        total: chats.size,
        counts,
        answers: [...answers].map(([label, count]) => ({ label, count })),
      };
    });

  const conversations = await prisma.conversation.findMany({
    where: { vendorId, id: { in: people.map((p) => p.conversationId) } },
    select: {
      id: true,
      lead: { select: { companyName: true, whatsappName: true, phoneNumber: true } },
    },
  });
  const leads = new Map(conversations.map((c) => [c.id, c.lead]));

  return {
    campaigns: rows,
    people: people
      .map((person) => {
        const lead = leads.get(person.conversationId);
        return {
          ...person,
          company: realName(lead?.companyName) || "",
          person: realName(lead?.whatsappName) || "",
          phone: lead?.phoneNumber || "",
        };
      })
      .sort((a, b) => b.repliedAt - a.repliedAt),
  };
}
