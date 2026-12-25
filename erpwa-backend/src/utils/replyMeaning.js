/** Works out what a customer's reply to a campaign means. */

const AUTO_REPLY =
  /(thank(s| you)|shukran) for (contacting|connecting|reaching out|using our|your (message|interest in our)|get(ting)? in touch)|(unavailable|closed) (right now|at the moment)|we('| wi)ll (get back|respond|reply|come back)|(how (may|can) (i|we) (help|assist) you)|شكر[اً]* (لك |لكم )?(على |ل)?\s?تو/i;
// A greeting set up in WhatsApp is often long or has links, and comes at once
const AUTO_REPLY_MS = 15 * 60 * 1000;
const LONG_TEXT = 120;

const NEGATIVE =
  /\b(no|nope|not|never|don'?t|can'?t|won'?t|stop|unsubscribe|remove|block|spam|wrong (number|person)|unable|busy)\b/i;
const POSITIVE =
  /\b(yes|yeah|yep|sure|ok(ay)?|interested|buy|book(ing)?|register|join|attend|coming|call me|contact me)\b/i;
const QUESTION =
  /\?|\b(how much|how many|price|pricing|cost|rates?|charges?|fees?|details?|information|more info|brochure|catalog(ue)?|location|venue|stalls?|when|where|what|which|send me|share)\b/i;
// Asking for more also counts when the sentence has a "no" in it
const CLEAR_QUESTION = /\b(how much|price|pricing|cost|details?|brochure|more info)\b/i;

export function isAutoReply(text, msAfterCampaign) {
  if (AUTO_REPLY.test(text)) return true;
  return (
    msAfterCampaign <= AUTO_REPLY_MS &&
    (text.length > LONG_TEXT || /https?:\/\//i.test(text))
  );
}

/** "yes", "no" or null for the words on a button. */
export function getButtonMeaning(label) {
  if (NEGATIVE.test(label)) return "no";
  return POSITIVE.test(label) ? "yes" : null;
}

/** "maybe" when a typed reply sounds interested, "no", or null when unclear. */
export function getTextMeaning(text) {
  // Phones often type a curly apostrophe
  const plain = text.replace(/’/g, "'");
  if (CLEAR_QUESTION.test(plain)) {
    return /\bnot interested\b/i.test(plain) ? "no" : "maybe";
  }
  if (NEGATIVE.test(plain)) return "no";
  return POSITIVE.test(plain) || QUESTION.test(plain) ? "maybe" : null;
}
