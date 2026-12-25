import type { Message } from "@/lib/types";

/** What a quoted message shows: its text, or what kind of message it was. */
export function getReplyPreview(message: Message): {
  text: string;
  thumbnailUrl?: string;
} {
  const { template, outboundPayload: payload } = message;
  const header = template?.header;
  const media = payload?.image || payload?.video || payload?.document;
  const type = message.messageType?.toLowerCase();

  const is = (kind: "image" | "video" | "audio") =>
    !!message.mimeType?.startsWith(`${kind}/`) ||
    type === kind ||
    !!payload?.[kind] ||
    header?.type === kind.toUpperCase();

  const text =
    (message.text || "")
      .replace(/^\[(image|video|audio|document|sticker)(?:\s+message)?\]\s*/i, "")
      .trim() ||
    message.caption?.trim() ||
    template?.body?.text?.trim() ||
    media?.caption?.trim() ||
    payload?.interactive?.body?.text?.trim();

  let label = "Message";
  if (type === "sticker") label = "Sticker";
  else if (is("image")) label = "📷 Photo";
  else if (is("video")) label = "🎥 Video";
  else if (is("audio")) label = "🎵 Audio";
  else if (message.mediaUrl || payload?.document || header?.type === "DOCUMENT")
    label = "📄 Document";
  else if (template) label = "📝 Template";

  return {
    text: text || label,
    thumbnailUrl: is("image")
      ? message.mediaUrl ||
        header?.mediaUrl ||
        payload?.image?.link ||
        payload?.image?.url
      : undefined,
  };
}
