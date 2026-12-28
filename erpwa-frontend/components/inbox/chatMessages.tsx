"use client";

import { AnimatePresence } from "framer-motion";
import type { Message, Conversation } from "@/lib/types";
import { canForward } from "@/lib/forwardMessages";
import { SelectBox } from "./forwardDialog";
import MessageBubble from "./messageBubble";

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
    <div className="relative z-10 h-full overflow-y-auto">
      <div className="p-3 sm:p-4 space-y-2">
        <AnimatePresence>
          {messages.map((msg, i) => (
            <div key={msg.id} id={`message-${msg.id}`} className="rounded-lg">
              {(i === 0 ||
                isNewDay(messages[i - 1].timestamp, msg.timestamp)) && (
                <div className="flex justify-center my-4">
                  <span className="px-3 py-1 text-xs rounded-full bg-[#D1D7DB] dark:bg-[#182229] text-[#54656f] dark:text-[#8696a0] shadow-sm font-medium">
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
