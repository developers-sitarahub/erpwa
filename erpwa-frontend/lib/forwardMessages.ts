import api from "@/lib/api";
import type { Message } from "@/lib/types";

// The same limits as the server
export const MAX_FORWARD_CHATS = 5;
export const MAX_FORWARD_MESSAGES = 30;

/** Whether a message has content that can be sent to another chat. */
export function canForward(message: Message) {
  if (message.notice?.kind === "hidden") return false;
  return !!(
    message.text?.replace(/^\[[^\]]*\]$/, "").trim() ||
    message.caption ||
    message.mediaUrl ||
    message.template?.body?.text ||
    message.template?.header?.mediaUrl ||
    message.outboundPayload?.image?.link
  );
}

export async function forwardMessages(body: {
  messageIds: string[];
  conversationIds: string[];
  text: string;
}) {
  const { data } = await api.post<{
    results: { conversationId: string; error: string | null }[];
  }>("/vendor/whatsapp/forward-messages", body);
  return data.results;
}
