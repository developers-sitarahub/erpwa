/**
 * Totals for the insights page, from the delivery statuses Meta sends for every
 * message (kept in ActivityLog).
 */

import prisma from "../prisma.js";
import { getMessageCost, getMonth } from "../utils/whatsappPricing.js";

const CATEGORIES = ["service", "utility", "marketing", "authentication"];

const isTemplateType = (type) => /template|campaign/i.test(type || "");

/** Billing category and cost of an outbound activity log. */
export function getLogBilling({ type, status, phoneNumber, payload, createdAt }) {
  const pricing = payload?.pricing;
  const templateCategory = isTemplateType(type) ? "marketing" : null;
  return {
    category:
      CATEGORIES.find((c) => pricing?.category?.toLowerCase().startsWith(c)) ||
      templateCategory ||
      "service",
    cost: getMessageCost({
      status,
      pricingType: pricing?.type,
      category: pricing?.category,
      templateCategory,
      phoneNumber,
      month: getMonth(createdAt),
    }),
  };
}

/** Every message that went out, once, with its category and cost. */
async function getSentMessages(vendorId, since) {
  const logs = await prisma.activityLog.findMany({
    where: {
      vendorId,
      event: "Sent",
      status: { in: ["sent", "delivered", "read"] },
      ...(since && { createdAt: { gte: since } }),
    },
    select: {
      id: true,
      messageId: true,
      type: true,
      status: true,
      phoneNumber: true,
      payload: true,
      createdAt: true,
    },
  });
  const unique = new Map(logs.map((log) => [log.messageId || log.id, log]));
  return [...unique.values()].map((log) => ({ ...log, ...getLogBilling(log) }));
}

const sumCost = (messages) =>
  Number(messages.reduce((sum, m) => sum + m.cost, 0).toFixed(4));

/** Used by /analytics/whatsapp/vendor/:id */
export async function getVendorBillingSummary(vendorId) {
  const messages = await getSentMessages(vendorId);
  const count = (category) => messages.filter((m) => m.category === category).length;
  const totalCost = sumCost(messages);

  return {
    totalMessages: messages.length,
    totalConversations: messages.length,
    serviceConversations: count("service"),
    utilityConversations: count("utility"),
    marketingConversations: count("marketing"),
    authenticationConversations: count("authentication"),
    totalMetaCost: totalCost,
    totalChargedCost: totalCost,
  };
}

/** Used by /analytics/whatsapp/vendor/:id/summary */
export async function getVendorDashboardSummary(vendorId) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const messages = await getSentMessages(vendorId, startOfMonth);

  return {
    messagesToday: messages.filter((m) => m.createdAt >= startOfToday).length,
    messagesThisMonth: messages.length,
    conversationsThisMonth: messages.length,
    costThisMonth: sumCost(messages),
  };
}

export async function trackMessage(params) {
  const { vendorId, waMessageId, phoneNumber, direction, messageType, status, conversationId, pricingCategory } = params;
  if (!vendorId || !waMessageId) return null;

  try {
    return await prisma.whatsappMessage.upsert({
      where: { waMessageId },
      update: {
        status: status || undefined,
        conversationId: conversationId || undefined,
        pricingCategory: pricingCategory || undefined,
      },
      create: {
        vendorId,
        waMessageId,
        phoneNumber: phoneNumber || "unknown",
        direction: direction || "outbound",
        messageType: messageType || null,
        status: status || null,
        conversationId: conversationId || null,
        pricingCategory: pricingCategory || null,
      },
    });
  } catch (err) {
    console.error("❌ trackMessage error:", err.message);
    return null;
  }
}

export async function processConversationBilling(params) {
  // This is now a no-op since billing is computed from ActivityLog
  // Keeping the export so existing webhook code doesn't break
  return null;
}
