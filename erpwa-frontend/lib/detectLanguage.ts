const NOT_TEXT = /https?:\/\/\S+|\S+@\S+|\{\{[^{}]*\}\}/g;
const LETTER = /\p{L}/gu;
const DEVANAGARI = /\p{Script=Devanagari}/u;
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}\p{Script=Devanagari}]/gu;

// Common Hindi words typed in English letters. Words that other languages also
// use, such as "ka" or "ke", are left out.
const HINGLISH =
  /\b(aap|aapka|aapke|aapko|aaunga|aayenge|abhi|accha|acha|achha|bahut|batao|bataye|bhai|bhej|bhejo|bhejiye|bhi|chahiye|dhanyawad|dijiye|haan|hai|hain|hoga|hoon|kahan|kaise|kaisa|karna|karo|kitna|kitne|kitni|krna|kya|kyu|kyun|lekin|matlab|mein|mera|mere|mujhe|nahi|nahin|namaste|namaskar|raha|rahe|rahi|shukriya|theek|thik|wala|wale)\b/i;

// What Amazon Translate can't do, so these get no button. The full list is at
// https://docs.aws.amazon.com/translate/latest/dg/what-is-languages.html
const UNSUPPORTED = ["be", "eu", "ku", "lo", "or", "yo"];
const UNSUPPORTED_SCRIPT =
  /[\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}\p{Script=Oriya}\p{Script=Tibetan}]/u;
// Zulu, Xhosa, Sotho and Tswana, which the detector doesn't know
const UNSUPPORTED_WORDS =
  /\b(ngiya\p{L}+|ngicela|siyabonga|sawubona|sanibonani|yebo|enkosi|ndiya\p{L}+|ndicela|molweni|dumela|dumelang|leboha|leboga)(?!\p{L})/iu;

const count = (text: string, pattern: RegExp) =>
  text.match(pattern)?.length ?? 0;

/**
 * Whether to offer a translation: the message isn't in English, Hindi or
 * Hinglish, and its language can be translated.
 */
export async function needsTranslation(message: string): Promise<boolean> {
  const text = message.replace(NOT_TEXT, " ");
  const letters = count(text, LETTER);
  if (letters < 2) return false;

  // A name in another script inside an English message doesn't count
  const isOtherScript = count(text, OTHER_SCRIPT) / letters > 0.3;
  const cannotTranslate = isOtherScript
    ? UNSUPPORTED_SCRIPT.test(text)
    : HINGLISH.test(text) || UNSUPPORTED_WORDS.test(text);
  if (cannotTranslate) return false;

  // Loaded only when needed because the language data is large
  const { eld } = await import("eld/extrasmall");
  const result = eld.detect(text);
  if (result.isReliable() && UNSUPPORTED.includes(result.language)) return false;
  if (isOtherScript) return true;
  if (result.isReliable()) return !["en", "hi"].includes(result.language);

  // Unsure: possibly a language it doesn't know, such as Swahili. One or two
  // words are more often a name or "Hi", so those are left alone.
  return !DEVANAGARI.test(text) && count(text, /\p{L}{2,}/gu) >= 3;
}
