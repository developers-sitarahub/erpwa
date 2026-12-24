/** A stored phone number doesn't count as a name. */
const realName = (value?: string | null) => {
  const name = (value ?? "").trim();
  return /^[+\d\s()-]*$/.test(name) ? "" : name;
};

/**
 * One line for a chat: "Person (Company)", or whichever is known.
 * Keep in step with erpwa-backend/src/utils/leadName.js.
 */
export function getLeadName(lead?: {
  companyName?: string | null;
  whatsappName?: string | null;
}): string {
  const person = realName(lead?.whatsappName);
  const company = realName(lead?.companyName);
  if (person && company && person !== company) return `${person} (${company})`;
  return person || company;
}
