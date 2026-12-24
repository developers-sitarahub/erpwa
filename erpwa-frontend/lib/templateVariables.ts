/**
 * Template blanks. GPSERP templates use numbers ({{1}}, {{2}}); templates made
 * in Meta often use names ({{name}}, {{phone}}). A template uses one style only.
 * Keep in step with erpwa-backend/src/utils/templateVariables.js.
 */
export type VariableSource = "custom" | "name" | "phone" | "company";

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;
const NAME_KEYS = ["name", "customer_name", "full_name", "first_name"];
const PHONE_KEYS = ["phone", "phone_number", "mobile", "mobile_number"];

const isNumber = (key: string) => /^\d+$/.test(key);

/** Unique blanks in the order values are given: by number, or by appearance. */
export function getTemplateVariables(text?: string | null): string[] {
  const keys = [
    ...new Set([...(text || "").matchAll(PLACEHOLDER)].map((m) => m[1])),
  ];
  return keys.every(isNumber)
    ? keys.sort((a, b) => Number(a) - Number(b))
    : keys;
}

/** {{name}} and {{phone}} come from the contact unless changed. */
export function getDefaultSource(key: string): VariableSource {
  if (NAME_KEYS.includes(key)) return "name";
  if (PHONE_KEYS.includes(key)) return "phone";
  return "custom";
}

export function fillTemplateText(
  text: string | null | undefined,
  values: string[],
): string {
  const keys = getTemplateVariables(text);
  return (text || "").replace(
    PLACEHOLDER,
    (match, key) => values[keys.indexOf(key)] || match,
  );
}

/** Custom blanks that still need a value, such as ["{{1}}"]. */
export function getMissingVariables(
  text: string | null | undefined,
  values: string[],
  sources: VariableSource[],
): string[] {
  return getTemplateVariables(text)
    .filter((_, i) => sources[i] === "custom" && !values[i]?.trim())
    .map((key) => `{{${key}}}`);
}

/** Add a blank to a template body, or explain why it can't be added. */
export function addTemplateVariable(
  body: string,
  kind: "number" | "name" | "phone",
): { body: string; error?: string } {
  const keys = getTemplateVariables(body);
  const usesNames = keys.some((key) => !isNumber(key));

  if (kind === "number" && usesNames) {
    return {
      body,
      error:
        "This template uses names like {{name}}. Type your own, such as {{offer}}, instead of a number.",
    };
  }
  if (kind !== "number" && keys.some(isNumber)) {
    return {
      body,
      error:
        "This template uses numbers like {{1}}. WhatsApp doesn't allow mixing them with names.",
    };
  }

  const key = kind === "number" ? String(keys.length + 1) : kind;
  const space = body && !/\s$/.test(body) ? " " : "";
  return { body: `${body}${space}{{${key}}}` };
}
