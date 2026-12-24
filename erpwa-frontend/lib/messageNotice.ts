import type { Message } from "@/lib/types";

/**
 * Messages whose content Meta doesn't share arrive as raw placeholders such as
 * "[errors message]". Use the notice title anywhere the text is shown.
 */
export function withNoticeText<T extends Pick<Message, "text" | "notice">>(
  message: T,
): T {
  return message.notice?.kind === "hidden"
    ? { ...message, text: message.notice.title }
    : message;
}
