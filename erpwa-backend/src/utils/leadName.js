// Chats started from a bare number store that number as the company name
export const realName = (value) => {
  const name = String(value ?? "").trim();
  return !name || /^[+\d\s()-]+$/.test(name) ? null : name;
};

/** The name to show: the saved one, or else their WhatsApp profile name. */
export const getLeadName = (lead) =>
  realName(lead?.companyName) ||
  realName(lead?.whatsappName) ||
  lead?.companyName ||
  "";
