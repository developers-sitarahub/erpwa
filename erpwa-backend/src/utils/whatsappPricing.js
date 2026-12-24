/** What Meta charges for a WhatsApp message, by country and category. */
import { MARKET_BY_CODE, RATE_CARDS, RATE_CATEGORIES } from "./metaRates.js";

/** The name on Meta's rate card for a full phone number, such as "India". */
export function getMarket(phoneNumber) {
  const number = String(phoneNumber ?? "").replace(/\D/g, "");
  for (let length = 4; length > 0; length--) {
    const market = MARKET_BY_CODE[number.slice(0, length)];
    if (market) return market;
  }
  return "Other";
}

/** Month in Indian time, such as "2027-01". Meta's prices change on the 1st. */
export const getMonth = (date = new Date()) =>
  new Date(date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);

const normalizeCategory = (category) =>
  String(category ?? "").toLowerCase().replace(/_/g, "-").replace("marketing-lite", "marketing");

/** Rate card for a month. Older months use the oldest card we have. */
export const getRateCard = (month = getMonth()) =>
  RATE_CARDS.find((card) => card.from <= month) || RATE_CARDS.at(-1);

/** Price in rupees for one delivered message, before tax. */
export function getPrice(category, market, month) {
  const { rates } = getRateCard(month);
  const index = RATE_CATEGORIES.indexOf(normalizeCategory(category));
  return (rates[market] || rates.Other)[index] ?? 0;
}

/**
 * Cost of one message. Meta says in the delivery status whether it was free
 * (`pricingType`); without that, only templates are counted as paid.
 */
export function getMessageCost({ status, pricingType, category, templateCategory, phoneNumber, month }) {
  if (!["delivered", "read"].includes(status)) return 0; // Only charged on delivery
  if (pricingType ? pricingType !== "regular" : !templateCategory) return 0;
  return getPrice(category || templateCategory, getMarket(phoneNumber), month);
}
