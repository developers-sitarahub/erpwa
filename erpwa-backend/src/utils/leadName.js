/**
 * A lead has a company (`companyName`) and a contact person (`whatsappName`,
 * typed in or taken from their WhatsApp profile). Older leads can have their
 * phone number stored as a name; that counts as empty.
 */
export const realName = (value) => {
  const name = String(value ?? "").trim();
  return !name || /^[+\d\s()-]+$/.test(name) ? null : name;
};

/** The profile name, if it can fill in this lead's empty contact person. */
export const getNewPersonName = (lead, profileName) => {
  const name = realName(profileName);
  // Some profiles are only an emoji or a dot
  return name && /\p{L}/u.test(name) && !realName(lead?.whatsappName)
    ? name
    : null;
};

/** One line for lists: "Person (Company)", or whichever is known. */
export const getLeadName = (lead) => {
  const person = realName(lead?.whatsappName);
  const company = realName(lead?.companyName);
  if (person && company && person !== company) return `${person} (${company})`;
  return person || company || "";
};

/** Name fields the lead and contact APIs return. */
export const getNameFields = (lead) => ({
  company_name: realName(lead.companyName) || "",
  contact_person: realName(lead.whatsappName) || "",
  display_name: getLeadName(lead),
});
