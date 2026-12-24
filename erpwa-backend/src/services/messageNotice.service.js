/**
 * Explains messages the inbox can't show or that weren't delivered, so chats
 * never show raw placeholders such as "[errors message]".
 */
// Only for real limits Meta puts on the business, never for unreadable messages
const RESTRICTED = "Message Restricted by Meta";
const NOT_DELIVERED = "Message not delivered";
const MEDIA_TYPES = ["image", "video", "audio", "document", "sticker"];
const DAY_MS = 24 * 60 * 60 * 1000;
// Meta only shares media from the 14 days before a phone app number connects
const MEDIA_SHARE_WINDOW_MS = 14 * DAY_MS;

const VIEW_ON_PHONE =
  "If this number is also in the WhatsApp Business app, open the chat there to see it.";

/** Failures where Meta itself limits the business, number or template. */
const RESTRICTION_REASONS = {
  368: "Meta restricted this WhatsApp account for breaking a platform policy.",
  130472: "Meta held this message back as part of a marketing experiment.",
  130497: "Meta doesn't allow this account to message people in this country.",
  131031: "Meta restricted or locked this WhatsApp account.",
  131048:
    "Meta limited this number because too many messages were blocked or reported as spam.",
  131049:
    "Meta limits how many marketing messages each person gets. Wait at least 24 hours before trying again.",
  131064: "Meta temporarily limited this account because of its template categories.",
  132015: "Meta paused this template because of low quality.",
  132016: "Meta disabled this template because of low quality.",
};

/** Ordinary failures, which are not Meta restrictions. */
const FAILURE_REASONS = {
  131026: "This person may not use WhatsApp or may need to update the app.",
  131042: "There is a problem with the payment method on this WhatsApp account.",
  131047:
    "More than 24 hours have passed since this person last replied. Send a template instead.",
  131050: "This person chose to stop marketing messages from this business.",
  131053: "WhatsApp couldn't process the attached file.",
  131056: "Too many messages were sent to this person in a short time. Try again later.",
};

export function getFailureNotice(errorCode) {
  const restriction = RESTRICTION_REASONS[errorCode];
  return {
    kind: "failed",
    title: restriction ? RESTRICTED : NOT_DELIVERED,
    detail:
      restriction ||
      FAILURE_REASONS[errorCode] ||
      (/^\d+$/.test(errorCode)
        ? `WhatsApp returned error ${errorCode}.`
        : "WhatsApp gave no reason."),
  };
}

/**
 * Returns { kind, title, detail }, or null when the message shows normally.
 * kind "hidden" replaces the message text; "failed" is shown below it.
 * Leave `message.media` out when it wasn't loaded, to skip the media check.
 */
export function getMessageNotice(message) {
  const payload = message.inboundPayload || message.outboundPayload || {};

  const isDeleted =
    message.messageType === "revoke" || payload.unsupported?.type === "revoke";
  if (isDeleted) {
    return {
      kind: "hidden",
      title: "This message was deleted",
      detail: "The sender deleted a message in this chat.",
    };
  }

  if (["errors", "unsupported"].includes(message.messageType)) {
    return {
      kind: "hidden",
      title: "Message can't be shown here",
      detail: `WhatsApp didn't share the content of this type of message. ${VIEW_ON_PHONE}`,
    };
  }

  if (message.messageType === "media_placeholder") {
    // The row is written during the import, so updatedAt is the import time
    const age =
      new Date(message.updatedAt || Date.now()) - new Date(message.createdAt);
    return age > MEDIA_SHARE_WINDOW_MS
      ? {
          kind: "hidden",
          title: "Photo or file too old to load",
          detail: `WhatsApp doesn't share photos or files older than 14 days. ${VIEW_ON_PHONE}`,
        }
      : {
          kind: "hidden",
          title: "Photo or file not loaded",
          detail: VIEW_ON_PHONE,
        };
  }

  if (message.direction === "outbound" && message.status === "failed") {
    return getFailureNotice(message.errorCode);
  }

  const sentByLink = payload[message.messageType]?.link;
  if (
    MEDIA_TYPES.includes(message.messageType) &&
    message.media?.length === 0 &&
    !sentByLink &&
    message.content === `[${message.messageType} message]`
  ) {
    return {
      kind: "hidden",
      title: "Photo or file not loaded",
      detail: VIEW_ON_PHONE,
    };
  }

  return null;
}
