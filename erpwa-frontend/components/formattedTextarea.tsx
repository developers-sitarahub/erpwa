"use client";

import { useRef } from "react";
import {
  Bold,
  Code,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
  TextQuote,
  Type,
} from "lucide-react";
import {
  applyFormat,
  handleFormatShortcut,
  type TextFormat,
} from "@/lib/whatsappFormat";
import { cn } from "@/lib/utils";

const FORMATS: { format: TextFormat; label: string; icon: typeof Bold }[] = [
  { format: "bold", label: "Bold (Ctrl+B)", icon: Bold },
  { format: "italic", label: "Italic (Ctrl+I)", icon: Italic },
  { format: "strike", label: "Strikethrough (Ctrl+Shift+X)", icon: Strikethrough },
  { format: "mono", label: "Monospace", icon: Type },
  { format: "code", label: "Inline code", icon: Code },
  { format: "bullets", label: "Bulleted list", icon: List },
  { format: "numbers", label: "Numbered list", icon: ListOrdered },
  { format: "quote", label: "Quote", icon: TextQuote },
];

/** A text box with buttons for WhatsApp's text formatting. */
export default function FormattedTextarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);

  return (
    <div>
      <div role="toolbar" aria-label="Text formatting" className="mb-1 flex flex-wrap gap-0.5">
        {FORMATS.map(({ format, label, icon: Icon }) => (
          <button
            key={format}
            type="button"
            title={label}
            aria-label={label}
            // Keep the text selected while clicking
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => ref.current && applyFormat(ref.current, format)}
            className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>
      <textarea
        {...props}
        ref={ref}
        onKeyDown={handleFormatShortcut}
        className={cn("block", className)}
      />
    </div>
  );
}
