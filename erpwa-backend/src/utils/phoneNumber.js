import prisma from "../prisma.js";

/**
 * WhatsApp identifies people by their full number without "+", such as
 * 919373827410. Replies always arrive under it, so a contact saved without the
 * country code would end up with a second chat.
 */
const digits = (value) => String(value ?? "").replace(/\D/g, "");

// 10 digits starting 6-9 is an Indian mobile, except complete New Zealand (64)
// and Singapore (65 8/9) numbers, which look the same. Those are left alone.
const INDIAN_MOBILE = /^(?!64|65[89])[6-9]\d{9}$/;

async function isIndianVendor(vendorId) {
  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    select: { country: true, whatsappDisplayPhoneNumber: true },
  });
  const ownNumber = digits(vendor?.whatsappDisplayPhoneNumber);
  if (ownNumber) return ownNumber.startsWith("91") && ownNumber.length === 12;
  return !vendor?.country || /^(india|in)$/i.test(vendor.country.trim());
}

/** The full number, adding India's code when an Indian business left it out. */
export async function getFullNumber(vendorId, value) {
  const number = digits(value);
  // "+" or "00" means the country code is already there
  if (String(value ?? "").trim().startsWith("+")) return number;
  if (number.startsWith("00")) return number.slice(2);

  const local = number.replace(/^0/, "");
  return INDIAN_MOBILE.test(local) && (await isIndianVendor(vendorId))
    ? `91${local}`
    : number;
}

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
  if (/^91[6-9]\d{9}$/.test(fullNumber)) {
    const local = fullNumber.slice(2);
    if ((await getFullNumber(vendorId, local)) === fullNumber) {
      variants.push(local, `0${local}`);
    }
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
