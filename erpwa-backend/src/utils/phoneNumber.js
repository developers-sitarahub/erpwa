import prisma from "../prisma.js";

/**
 * WhatsApp identifies people by their full number without "+", such as
 * 919373827410. The country code is never guessed: a wrong guess sends the
 * message to a stranger.
 */
const digits = (value) => String(value ?? "").replace(/\D/g, "");

// 10 digits starting 6-9 is an Indian mobile without its code, except complete
// New Zealand (64) and Singapore (65 8/9) numbers, which look the same.
const INDIAN_MOBILE = /^(?!64|65[89])[6-9]\d{9}$/;

export const MISSING_COUNTRY_CODE =
  "This number has no country code. Add it in front, such as 91 for India or 27 for South Africa.";

async function isIndianVendor(vendorId) {
  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    select: { country: true, whatsappDisplayPhoneNumber: true },
  });
  const ownNumber = digits(vendor?.whatsappDisplayPhoneNumber);
  if (ownNumber) return ownNumber.startsWith("91") && ownNumber.length === 12;
  return !vendor?.country || /^(india|in)$/i.test(vendor.country.trim());
}

/** The number as WhatsApp expects it: digits only, without "+" or "00". */
export const cleanNumber = (value) => digits(value).replace(/^00/, "");

/** True when a cleaned number clearly has no country code. */
export const lacksCountryCode = (number) =>
  number.startsWith("0") || INDIAN_MOBILE.test(number);

/**
 * The contact with this full number. One saved the short way, such as
 * 9373827410, is corrected so it keeps its name and chat.
 */
export async function findLeadByNumber(vendorId, fullNumber) {
  const lead = await prisma.lead.findFirst({
    where: { vendorId, phoneNumber: fullNumber },
  });
  if (lead) return lead;

  const variants = [`+${fullNumber}`];
  if (/^91[6-9]\d{9}$/.test(fullNumber) && (await isIndianVendor(vendorId))) {
    const local = fullNumber.slice(2);
    variants.push(local, `0${local}`);
  }
  const short = await prisma.lead.findFirst({
    where: { vendorId, phoneNumber: { in: variants } },
    orderBy: { createdAt: "asc" },
  });
  return short && changeLeadNumber(short, fullNumber);
}

export async function changeLeadNumber(lead, phoneNumber) {
  const updated = await prisma.lead.update({
    where: { id: lead.id },
    data: { phoneNumber },
  });
  // The contact list keeps its own copy; it may already have the full number
  try {
    await prisma.contact.updateMany({
      where: { vendorId: lead.vendorId, mobileNumber: lead.phoneNumber },
      data: { mobileNumber: phoneNumber },
    });
  } catch (err) {
    console.error("Failed to update the contact's number:", err.message);
  }
  return updated;
}
