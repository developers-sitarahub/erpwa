/**
 * Template blanks. GPSERP templates use numbers ({{1}}, {{2}}); templates made
 * in Meta often use names ({{name}}, {{phone}}). A template uses one style only.
 */
const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;
const NAME_KEYS = ["name", "customer_name", "full_name", "first_name"];
const PHONE_KEYS = ["phone", "phone_number", "mobile", "mobile_number"];
const NO_NAME = "Valued Customer";

const isNumber = (key) => /^\d+$/.test(key);
const isBlank = (value) => !String(value ?? "").trim();

/** Unique blanks in the order values are given: by number, or by appearance. */
export function getTemplateVariables(text) {
  const keys = [
    ...new Set([...String(text || "").matchAll(PLACEHOLDER)].map((m) => m[1])),
  ];
  return keys.every(isNumber) ? keys.sort((a, b) => a - b) : keys;
}

export function hasNamedVariables(text) {
  return getTemplateVariables(text).some((key) => !isNumber(key));
}

/** Why Meta would reject these blanks, or null if they are fine. */
export function getVariableProblem(text) {
  const named = getTemplateVariables(text).filter((key) => !isNumber(key));
  if (!named.length) return null;
  if (named.length !== getTemplateVariables(text).length) {
    return "Use either numbers like {{1}} or names like {{name}} in a template, not both.";
  }
  const invalid = named.find((key) => !/^[a-z][a-z0-9_]*$/.test(key));
  return invalid
    ? `{{${invalid}}} must use only lowercase letters, numbers and underscores.`
    : null;
}

// Chats started from a bare number store that number as the company name
const realName = (value) =>
  isBlank(value) || /^[+\d\s()-]+$/.test(value) ? null : String(value).trim();

function getContactValue(source, lead, phone) {
  if (source === "phone") return lead?.phoneNumber || phone || "";
  if (source === "company") return realName(lead?.companyName) || NO_NAME;
  return realName(lead?.companyName) || realName(lead?.whatsappName) || NO_NAME;
}

function getDefaultSource(key) {
  if (NAME_KEYS.includes(key)) return "name";
  if (PHONE_KEYS.includes(key)) return "phone";
  return "custom";
}

/**
 * One value per blank for this contact. `sources` says where each value comes
 * from: "custom", "name", "phone" or "company". Empty {{name}} and {{phone}}
 * blanks are filled in from the contact.
 */
export function resolveVariables({ text, values = [], sources = [], lead, phone }) {
  return getTemplateVariables(text).map((key, i) => {
    const chosen = sources?.[i];
    if (["name", "phone", "company"].includes(chosen)) {
      return getContactValue(chosen, lead, phone);
    }
    if (!isBlank(values?.[i])) return String(values[i]);
    const source = getDefaultSource(key);
    return source === "custom" ? "" : getContactValue(source, lead, phone);
  });
}

/** Blanks that still have no value. */
export function getMissingVariables(text, values) {
  return getTemplateVariables(text).filter((_, i) => isBlank(values[i]));
}

/** Parameters for Meta's send API. Named blanks must carry their name. */
export function buildTextParameters(text, values) {
  return getTemplateVariables(text).map((key, i) => ({
    type: "text",
    ...(isNumber(key) ? {} : { parameter_name: key }),
    // Meta rejects empty values
    text: isBlank(values[i]) ? " " : String(values[i]),
  }));
}

export function fillTemplateText(text, values = []) {
  const keys = getTemplateVariables(text);
  return String(text || "").replace(PLACEHOLDER, (match, key) => {
    const value = values[keys.indexOf(key)];
    return isBlank(value) ? match : String(value);
  });
}

/** Sample values Meta needs to review a new template. */
export function buildBodyExample(text) {
  const keys = getTemplateVariables(text);
  if (!keys.length) return undefined;
  if (!hasNamedVariables(text)) {
    return { body_text: [keys.map((_, i) => `Sample${i + 1}`)] };
  }
  const samples = { name: "Priya Sharma", phone: "919876543210", custom: "Sample" };
  return {
    body_text_named_params: keys.map((key) => ({
      param_name: key,
      example: samples[getDefaultSource(key)],
    })),
  };
}
