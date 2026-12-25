"use client";

import { useEffect, useRef } from "react";
import { EmojiPicker, type EmojiPickerListComponents } from "frimousse";

// Defined once: new components on each render would rebuild the whole grid
const LIST_COMPONENTS: Partial<EmojiPickerListComponents> = {
  CategoryHeader: ({ category, ...props }) => (
    <div
      {...props}
      className="bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground"
    >
      {category.label}
    </div>
  ),
  Row: ({ children, ...props }) => (
    <div {...props} className="flex px-2">
      {children}
    </div>
  ),
  Emoji: ({ emoji, ...props }) => (
    <button
      {...props}
      className={`flex h-9 w-[12.5%] items-center justify-center rounded-lg text-2xl leading-none ${
        emoji.isActive ? "bg-muted" : ""
      }`}
    >
      {emoji.emoji}
    </button>
  ),
};

/** Emoji window above the typing box. Stays open so several can be added. */
export default function EmojiPanel({
  onSelect,
  onClose,
}: {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // The typing bar stays usable, and its emoji button closes the panel
      if (!panelRef.current?.contains(target) && !target.closest("[data-typing-bar]")) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Emoji"
      className="absolute bottom-full left-2 z-40 mb-2 max-w-[calc(100%-1rem)] overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-2xl sm:left-4"
    >
      <EmojiPicker.Root
        columns={8}
        emojibaseUrl="/emoji"
        onEmojiSelect={({ emoji }) => onSelect(emoji)}
        className="flex h-80 w-[21rem] max-w-full flex-col"
      >
        <div className="flex items-center gap-2 p-2">
          <EmojiPicker.Search
            placeholder="Search emoji"
            aria-label="Search emoji"
            className="min-w-0 flex-1 rounded-full bg-muted/60 px-4 py-2 text-sm outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-primary"
          />
          <EmojiPicker.SkinToneSelector
            title="Skin tone"
            className="rounded-lg p-1.5 text-xl leading-none hover:bg-muted"
          />
        </div>
        <EmojiPicker.Viewport className="relative min-h-0 flex-1 outline-none">
          <EmojiPicker.Loading className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Loading…
          </EmojiPicker.Loading>
          <EmojiPicker.Empty className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            No emoji found
          </EmojiPicker.Empty>
          <EmojiPicker.List
            className="select-none pb-2"
            components={LIST_COMPONENTS}
          />
        </EmojiPicker.Viewport>
      </EmojiPicker.Root>
    </div>
  );
}
