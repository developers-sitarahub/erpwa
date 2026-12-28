"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, Search, Send, X } from "lucide-react";
import { toast } from "react-toastify";
import { getErrorMessage } from "@/lib/errorMessage";
import { forwardMessages, MAX_FORWARD_CHATS } from "@/lib/forwardMessages";
import { getReplyPreview } from "@/lib/replyPreview";
import { formatPhone, matchesPhone } from "@/lib/phoneNumber";
import type { Conversation, Message } from "@/lib/types";
import { CountryFlag } from "@/components/phoneNumber";
import WhatsAppText from "@/components/whatsappText";

// Long lists are slow to draw; searching finds the rest
const MAX_ROWS = 100;

function getClosedReason(conversation: Conversation, now: number) {
  if (conversation.isBlocked) return "Blocked";
  const expiresAt = conversation.sessionExpiresAt;
  return expiresAt && new Date(expiresAt).getTime() > now
    ? null
    : "24-hour window closed";
}

interface Props {
  messages: Message[];
  conversations: Conversation[];
  onClose: () => void;
  onForwarded: () => void;
}

/** "Forward message to" window, where the user picks the chats. */
export default function ForwardDialog({
  messages,
  conversations,
  onClose,
  onForwarded,
}: Props) {
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector("input")?.focus();
    return () => previous?.focus();
  }, []);

  const search = query.trim().toLowerCase();
  const found = conversations
    .filter(
      (c) =>
        !search ||
        c.companyName?.toLowerCase().includes(search) ||
        matchesPhone(c.phone, search),
    )
    .map((conversation) => ({
      conversation,
      closedReason: getClosedReason(conversation, now),
    }));
  const open = found.filter((row) => !row.closedReason);
  const closed = found.filter((row) => row.closedReason);
  const nameOf = (id: string) =>
    conversations.find((c) => c.id === id)?.companyName || "Unknown";

  const toggle = (id: string) => {
    setError("");
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((selected) => selected !== id));
    } else if (selectedIds.length >= MAX_FORWARD_CHATS) {
      setError(`You can forward to up to ${MAX_FORWARD_CHATS} chats at once.`);
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const send = async () => {
    if (!selectedIds.length || isSending) return;
    setIsSending(true);
    setError("");
    try {
      const results = await forwardMessages({
        messageIds: messages.map((m) => m.id),
        conversationIds: selectedIds,
        text: note,
      });
      const failed = results.filter((r) => r.error);
      const sentCount = results.length - failed.length;
      if (sentCount) {
        toast.success(
          `Forwarded to ${sentCount === 1 ? nameOf(results.find((r) => !r.error)!.conversationId) : `${sentCount} chats`}`,
        );
      }
      failed.forEach((r) =>
        toast.error(`${nameOf(r.conversationId)}: ${r.error}`),
      );
      onForwarded();
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't forward. Please try again."));
      setIsSending(false);
    }
  };

  const close = () => !isSending && onClose();

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
    if (e.key !== "Tab") return;
    // Keep keyboard focus inside the window
    const items = dialogRef.current!.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled)",
    );
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge) {
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0]).focus();
    }
  };

  const renderRow = ({ conversation, closedReason }: (typeof found)[number]) => {
    const isSelected = selectedIds.includes(conversation.id);
    return (
      <button
        key={conversation.id}
        type="button"
        role="checkbox"
        aria-checked={isSelected}
        disabled={!!closedReason || isSending}
        onClick={() => toggle(conversation.id)}
        className="flex w-full items-center gap-4 px-5 py-2.5 text-left transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
      >
        <SelectBox isChecked={isSelected} />
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-foreground">
          {conversation.companyName?.replace(/^\+/, "").charAt(0)?.toUpperCase() || "?"}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span className="truncate">{conversation.companyName}</span>
            <CountryFlag phone={conversation.phone} hasTooltip={false} />
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {closedReason || formatPhone(conversation.phone)}
          </span>
        </span>
      </button>
    );
  };

  const preview = getReplyPreview(messages[0]);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-0 sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="forward-title"
        onKeyDown={handleKeyDown}
        className="flex h-full w-full flex-col overflow-hidden bg-card text-foreground shadow-2xl sm:h-[min(85vh,44rem)] sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-center gap-4 px-5 pb-3 pt-4">
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="-ml-1 rounded-full p-1 hover:bg-muted"
          >
            <X className="h-5 w-5" />
          </button>
          <h2 id="forward-title" className="font-medium">
            Forward {messages.length === 1 ? "message" : `${messages.length} messages`} to
          </h2>
        </div>

        <div className="px-5 pb-2">
          <label className="flex items-center gap-3 rounded-full border-2 border-transparent bg-muted/60 px-4 py-2 focus-within:border-primary">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or number"
              aria-label="Search name or number"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {open.length > 0 && (
            <>
              <p className="px-5 py-2 text-sm text-muted-foreground">
                Recent chats
              </p>
              {open.slice(0, MAX_ROWS).map(renderRow)}
            </>
          )}
          {closed.length > 0 && (
            <>
              <p className="px-5 pb-2 pt-4 text-sm text-muted-foreground">
                Can&apos;t receive this now
                <span className="block text-xs">
                  WhatsApp only allows forwards within 24 hours of the
                  customer&apos;s last message. Send these a template instead.
                </span>
              </p>
              {closed.slice(0, MAX_ROWS).map(renderRow)}
            </>
          )}
          {Math.max(open.length, closed.length) > MAX_ROWS && (
            <p className="px-5 py-3 text-center text-xs text-muted-foreground">
              Search to find more chats
            </p>
          )}
          {found.length === 0 && (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              No chats found
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="px-5 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        {selectedIds.length > 0 && (
          <div className="border-t border-border bg-muted/30 px-5 py-3">
            <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
              {preview.thumbnailUrl && (
                <img
                  src={preview.thumbnailUrl}
                  alt=""
                  className="h-8 w-8 shrink-0 rounded object-cover"
                />
              )}
              <span className="min-w-0 truncate">
                <WhatsAppText text={preview.text} singleLine />
              </span>
              {messages.length > 1 && (
                <span className="shrink-0">+{messages.length - 1} more</span>
              )}
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) send();
              }}
              maxLength={4096}
              disabled={isSending}
              placeholder="Add a message (optional)"
              aria-label="Add a message"
              className="mb-3 w-full rounded-full bg-muted/60 px-4 py-2 text-sm outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-primary"
            />
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm">
                {selectedIds.map(nameOf).join(", ")}
              </p>
              <button
                type="button"
                onClick={send}
                disabled={isSending}
                aria-label={isSending ? "Forwarding" : "Forward"}
                className="shrink-0 rounded-full bg-primary p-3 text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
              >
                {isSending ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Send className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The square tick box WhatsApp shows next to chats and messages. */
export function SelectBox({ isChecked }: { isChecked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border-2 ${
        isChecked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-muted-foreground"
      }`}
    >
      {isChecked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </span>
  );
}
