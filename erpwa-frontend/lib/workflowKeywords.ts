interface StartData {
  keywords?: string[];
  triggerKeyword?: string;
}

/**
 * Each keyword is a whole phrase and may contain commas. Older chatbots saved
 * one text such as "hi, hello", which matches as a whole and in its parts.
 */
export function getKeywords(data?: StartData): string[] {
  if (Array.isArray(data?.keywords)) return data.keywords;
  const text = data?.triggerKeyword?.trim();
  if (!text) return [];
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  return [...new Set([text, ...parts])];
}

export const cleanKeyword = (value: string) => value.replace(/\s+/g, " ").trim();
