/** Adds up what Meta charges for campaigns and templates. */
import prisma from "../prisma.js";
import { decrypt } from "../utils/encryption.js";
import {
  getMarket,
  getMessageCost,
  getPrice,
} from "../utils/whatsappPricing.js";

const GRAPH = "https://graph.facebook.com/v25.0";
const DAY = 24 * 60 * 60;
const CACHE_MS = 10 * 60 * 1000;

/** Delivered messages, grouped by everything that decides the price. */
const getDeliveredGroups = (vendorId) => prisma.$queryRaw`
  SELECT m."campaignId", t.id AS "templateId", lower(t.category) AS "templateCategory",
    log.pricing->>'category' AS category, log.pricing->>'type' AS "pricingType",
    left(COALESCE(log."phoneNumber", regexp_replace(l."phoneNumber", '\\D', '', 'g')), 4) AS "phoneNumber",
    to_char(m."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
    count(*)::int AS count
  FROM "Message" m
  JOIN "Conversation" c ON c.id = m."conversationId"
  JOIN "Lead" l ON l.id = c."leadId"
  LEFT JOIN "Template" t ON t.id = m."outboundPayload"->>'templateId'
  LEFT JOIN LATERAL (
    SELECT a.payload->'pricing' AS pricing, a."phoneNumber"
    FROM "ActivityLog" a
    WHERE a."messageId" = m."whatsappMessageId" AND a.payload->'pricing' IS NOT NULL
    LIMIT 1
  ) log ON true
  WHERE m."vendorId" = ${vendorId} AND m.direction = 'outbound'
    AND m.status IN ('delivered', 'read')
    AND (m."campaignId" IS NOT NULL OR t.id IS NOT NULL)
  GROUP BY 1, 2, 3, 4, 5, 6, 7`;

function addUp(groups, key) {
  const totals = new Map();
  for (const group of groups) {
    if (!group[key]) continue;
    const total = totals.get(group[key]) || { spent: 0, delivered: 0 };
    total.spent += getMessageCost({ ...group, status: "delivered" }) * group.count;
    total.delivered += group.count;
    totals.set(group[key], total);
  }
  return totals;
}

/** Map of campaign ID to { spent, delivered }. */
export const getCampaignCosts = async (vendorId) =>
  addUp(await getDeliveredGroups(vendorId), "campaignId");

const metaSpendCache = new Map();

/**
 * Meta's own figures per template for the last 90 days, by Meta template ID.
 * Null when Meta doesn't give them.
 */
async function getMetaSpend(vendor, metaIds) {
  if (!vendor.whatsappAccessToken || !vendor.whatsappBusinessId || !metaIds.length) {
    return null;
  }
  const cacheKey = `${vendor.whatsappBusinessId}:${[...metaIds].sort().join()}`;
  const cached = metaSpendCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.spend;

  let spend = null;
  try {
    const token = decrypt(vendor.whatsappAccessToken);
    const get = async (path) => {
      const resp = await fetch(`${GRAPH}/${vendor.whatsappBusinessId}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error?.message || `HTTP ${resp.status}`);
      return data;
    };

    const { currency } = await get("?fields=currency");
    const end = Math.floor(Date.now() / 1000);
    const totals = new Map();
    for (let i = 0; i < metaIds.length; i += 10) { // Meta takes 10 at a time
      const query = new URLSearchParams({
        start: end - 89 * DAY,
        end,
        granularity: "daily",
        metric_types: "cost,delivered",
        template_ids: `[${metaIds.slice(i, i + 10).join()}]`,
        limit: 1000,
      });
      let after = "";
      do {
        const page = await get(`/template_analytics?${query}${after && `&after=${after}`}`);
        for (const point of (page.data || []).flatMap((d) => d.data_points || [])) {
          const total = totals.get(point.template_id) || { spent: 0, delivered: 0, currency };
          total.spent += point.cost?.find((c) => c.type === "amount_spent")?.value || 0;
          total.delivered += point.delivered || 0;
          totals.set(point.template_id, total);
        }
        after = page.paging?.next ? encodeURIComponent(page.paging.cursors?.after || "") : "";
      } while (after);
    }
    spend = totals;
  } catch (err) {
    console.error("[Costs] Meta gave no template costs:", err.message);
  }
  metaSpendCache.set(cacheKey, { at: Date.now(), spend });
  return spend;
}

/**
 * Per template: what was spent, and the price per message in the countries this
 * business sends to most.
 */
export async function getTemplateCosts(vendorId) {
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor?.whatsappPhoneNumberId) return {};

  const [templates, groups] = await Promise.all([
    prisma.template.findMany({
      where: { vendorId, whatsappPhoneNumberId: vendor.whatsappPhoneNumberId },
      select: { id: true, category: true, languages: { select: { metaId: true } } },
    }),
    getDeliveredGroups(vendorId),
  ]);
  const metaSpend = await getMetaSpend(vendor, [
    ...new Set(templates.flatMap((t) => t.languages.map((l) => l.metaId)).filter(Boolean)),
  ]);
  const ownTotals = addUp(groups, "templateId");

  const markets = new Map();
  for (const { phoneNumber, count } of groups) {
    const market = getMarket(phoneNumber);
    markets.set(market, (markets.get(market) || 0) + count);
  }
  const mainMarkets = [...markets].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => m);
  if (!mainMarkets.length) {
    mainMarkets.push(
      vendor.whatsappDisplayPhoneNumber ? getMarket(vendor.whatsappDisplayPhoneNumber) : "India",
    );
  }

  return Object.fromEntries(
    templates.map(({ id, category, languages }) => {
      let total = { spent: 0, delivered: 0, currency: "INR" };
      for (const { metaId } of languages) {
        const meta = metaSpend?.get(metaId);
        if (!meta) continue;
        total = {
          spent: total.spent + meta.spent,
          delivered: total.delivered + meta.delivered,
          currency: meta.currency || "INR",
        };
      }
      // Meta's figures run behind, so use our own count until they arrive
      const own = ownTotals.get(id);
      if (!total.delivered && own) total = { ...own, currency: "INR" };
      return [
        id,
        {
          ...total,
          prices: mainMarkets.map((market) => ({ market, price: getPrice(category, market) })),
        },
      ];
    }),
  );
}
