"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { History } from "lucide-react";
import type { Message, Conversation } from "@/lib/types";
import { canForward } from "@/lib/forwardMessages";
import { SelectBox } from "./forwardDialog";
import MessageBubble from "./messageBubble";

/** How many messages show at first, and how many "Load more" adds. */
const MESSAGES_PER_PAGE = 50;

interface Props {
  messages: Message[];
  conversation: Conversation;
  onOpenMenu: (msg: Message, rect: DOMRect) => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onReply: (message: Message) => void;
  setInputValue: (v: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  /** Set while the user is choosing messages to forward. */
  selectedIds: string[] | null;
  onToggleSelect: (id: string) => void;
}

/** While selecting, the whole row acts as one checkbox. */
function SelectableMessage({
  isSelecting,
  isSelected,
  isDisabled,
  onToggle,
  children,
}: {
  isSelecting: boolean;
  isSelected: boolean;
  isDisabled: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const checkbox = isSelecting && {
    role: "checkbox",
    tabIndex: 0,
    "aria-checked": isSelected,
    "aria-disabled": isDisabled,
    onClick: () => !isDisabled && onToggle(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      if (!isDisabled) onToggle();
    },
  };

  return (
    <div
      {...checkbox}
      className={
        isSelecting
          ? `-mx-3 flex items-center gap-4 px-3 py-1 sm:-mx-4 sm:px-4 ${
              isSelected ? "bg-primary/20" : ""
            } ${isDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-black/10"}`
          : undefined
      }
    >
      {isSelecting && <SelectBox isChecked={isSelected} />}
      <div
        className={isSelecting ? "pointer-events-none min-w-0 flex-1" : undefined}
        inert={isSelecting}
      >
        {children}
      </div>
    </div>
  );
}

export default function ChatMessages({
  messages,
  conversation,
  onOpenMenu,
  messagesEndRef,
  onReply,
  setInputValue,
  inputRef,
  selectedIds,
  onToggleSelect,
}: Props) {
  // Time of the oldest message to show, once the user has loaded more
  const [shownSince, setShownSince] = useState<string | null>(null);
  const lastPage = Math.max(messages.length - MESSAGES_PER_PAGE, 0);
  const sinceIndex = shownSince
    ? messages.findIndex((m) => m.timestamp >= shownSince)
    : -1;
  const start = sinceIndex < 0 ? lastPage : Math.min(sinceIndex, lastPage);
  const shownMessages = messages.slice(start);

  const scrollRef = useRef<HTMLDivElement>(null);
  const distanceToEnd = useRef<number | null>(null);
  const isAtEnd = useRef(true);
  const lastScrollTop = useRef(0);

  /** Show the messages from this one on, without moving what is on screen. */
  const loadFrom = (index: number) => {
    const box = scrollRef.current;
    if (box) distanceToEnd.current = box.scrollHeight - box.scrollTop;
    setShownSince(messages[Math.max(index, 0)].timestamp);
  };

  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box || distanceToEnd.current === null) return;
    box.scrollTop = box.scrollHeight - distanceToEnd.current;
    distanceToEnd.current = null;
  }, [start]);

  // Scrolling down to a new message still counts as being at the end
  const trackScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 40) isAtEnd.current = true;
    else if (scrollTop < lastScrollTop.current) isAtEnd.current = false;
    lastScrollTop.current = scrollTop;
  };

  /** Link previews load late, so keep the newest message in view. */
  const stayAtEnd = () => {
    if (isAtEnd.current) messagesEndRef.current?.scrollIntoView({ block: "end" });
  };

  /** A quoted message may be older than the ones shown. */
  const revealMessage = (id: string) => {
    const index = messages.findIndex((m) => m.id === id);
    if (index < 0 || index >= start) return;
    flushSync(() => loadFrom(index - 10));
  };

  const isNewDay = (a: string, b: string) =>
    new Date(a).toDateString() !== new Date(b).toDateString();

  const getDateLabel = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";

    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  return (
    <div
      ref={scrollRef}
      onScroll={trackScroll}
      className="relative z-10 h-full overflow-y-auto"
    >
      <div className="p-3 sm:p-4 space-y-2">
        {start > 0 && (
          <div className="flex justify-center py-1">
            <button
              type="button"
              onClick={() => loadFrom(start - MESSAGES_PER_PAGE)}
              className="flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm font-medium text-primary shadow-sm transition-colors hover:bg-muted"
            >
              <History className="h-4 w-4" />
              Load more
            </button>
          </div>
        )}
        <AnimatePresence>
          {shownMessages.map((msg, i) => (
            <div key={msg.id} id={`message-${msg.id}`} className="rounded-lg">
              {(i === 0 ||
                isNewDay(shownMessages[i - 1].timestamp, msg.timestamp)) && (
                <div className="flex justify-center my-4">
                  <span className="px-3 py-1 text-xs rounded-full bg-card text-muted-foreground shadow-sm font-medium">
                    {getDateLabel(msg.timestamp)}
                  </span>
                </div>
              )}

              <SelectableMessage
                isSelecting={!!selectedIds}
                isSelected={!!selectedIds?.includes(msg.id)}
                isDisabled={!canForward(msg)}
                onToggle={() => onToggleSelect(msg.id)}
              >
                <MessageBubble
                  message={msg}
                  conversation={conversation}
                  onOpenMenu={onOpenMenu}
                  allMessages={messages}
                  onReveal={revealMessage}
                  onGrow={stayAtEnd}
                  onReply={onReply}
                  setInputValue={setInputValue}
                  inputRef={inputRef}
                />
              </SelectableMessage>
            </div>
          ))}
        </AnimatePresence>

        <div ref={messagesEndRef} />
      </div>
    </div>
  );
}
