"use client";

import { useEffect, useState } from "react";
import { Forward, X } from "lucide-react";
import type { Conversation, Message } from "@/lib/types";
import ForwardDialog from "./forwardDialog";

/** Takes the place of the typing box while messages are being selected. */
export default function ForwardBar({
  messages,
  conversations,
  onClose,
}: {
  messages: Message[];
  conversations: Conversation[];
  onClose: () => void;
}) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  useEffect(() => {
    if (isDialogOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDialogOpen, onClose]);

  return (
    <div className="relative z-10 flex flex-shrink-0 items-center gap-4 border-t border-border bg-card px-4 py-3">
      <button
        type="button"
        onClick={onClose}
        aria-label="Cancel selection"
        className="rounded-full p-2 hover:bg-muted"
      >
        <X className="h-5 w-5" />
      </button>
      <p aria-live="polite" className="flex-1 text-sm font-medium">
        {messages.length} selected
      </p>
      <button
        type="button"
        onClick={() => setIsDialogOpen(true)}
        disabled={!messages.length}
        aria-label="Forward"
        title="Forward"
        className="rounded-full p-2 hover:bg-muted disabled:opacity-40"
      >
        <Forward className="h-5 w-5" />
      </button>

      {isDialogOpen && messages.length > 0 && (
        <ForwardDialog
          messages={messages}
          conversations={conversations}
          onClose={() => setIsDialogOpen(false)}
          onForwarded={onClose}
        />
      )}
    </div>
  );
}
