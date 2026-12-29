// One emoji as people see it: skin tones, flags, keycaps and joined emojis such
// as families count as one. Plain digits and signs like © are not emojis.
const EMOJI = String.raw`(?:\p{Regional_Indicator}{2}|[\d#*]\uFE0F?\u20E3|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))(?:\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}]+)?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)`;

const EMOJIS = new RegExp(`(${EMOJI}+)`, "gu");
const ONLY_EMOJIS = new RegExp(`^(?:${EMOJI}\\s*){1,3}$`, "u");
const EACH_EMOJI = new RegExp(EMOJI, "gu");

/** Splits text so that every second part is a run of emojis. */
export const splitEmojis = (text: string) => text.split(EMOJIS);

/** How many emojis a message has when it is just one to three of them, else 0. */
export const countLoneEmojis = (text: string) =>
  ONLY_EMOJIS.test(text) ? text.match(EACH_EMOJI)!.length : 0;
