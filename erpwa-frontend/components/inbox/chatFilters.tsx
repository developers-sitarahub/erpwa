"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ChatCountry {
  code: string;
  name: string;
  chats: number;
}

interface Props {
  isUnreadOnly: boolean;
  unreadChats: number;
  countries: ChatCountry[];
  /** The chosen country, or null for all locations. */
  country: ChatCountry | null;
  onUnreadOnlyChange: (isUnreadOnly: boolean) => void;
  onCountryChange: (country: ChatCountry | null) => void;
}

const pill = (isOn: boolean) =>
  cn(
    "flex h-8 min-w-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors",
    isOn
      ? "border-primary/40 bg-primary/15 text-primary"
      : "border-border text-muted-foreground hover:bg-muted/50",
  );

const Flag = ({ code }: { code: string }) => (
  <img
    src={`/flags/${code}.svg`}
    alt=""
    width={18}
    height={12}
    className="h-3 w-[18px] shrink-0 rounded-[2px] object-cover"
  />
);

/** All, Unread and location, below the chat search. */
export default function ChatFilters({
  isUnreadOnly,
  unreadChats,
  countries,
  country,
  onUnreadOnlyChange,
  onCountryChange,
}: Props) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const locationRef = useRef<HTMLDivElement>(null);
  const isAll = !isUnreadOnly && !country;

  useEffect(() => {
    if (!isMenuOpen) return;
    const closeOutside = (e: PointerEvent) => {
      if (!locationRef.current?.contains(e.target as Node)) setIsMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [isMenuOpen]);

  return (
    <div className="mt-2 flex items-center gap-2">
      <button
        type="button"
        aria-pressed={isAll}
        onClick={() => {
          onUnreadOnlyChange(false);
          onCountryChange(null);
        }}
        className={cn(pill(isAll), "shrink-0")}
      >
        All
      </button>
      <button
        type="button"
        aria-pressed={isUnreadOnly}
        onClick={() => onUnreadOnlyChange(!isUnreadOnly)}
        className={cn(pill(isUnreadOnly), "shrink-0")}
      >
        Unread
        {unreadChats > 0 && <span className="text-xs">{unreadChats}</span>}
      </button>

      <div ref={locationRef} className="relative min-w-0">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          className={cn(pill(!!country), "max-w-full")}
        >
          {country && <Flag code={country.code} />}
          <span className="truncate">{country?.name ?? "All locations"}</span>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 transition-transform",
              isMenuOpen && "rotate-180",
            )}
          />
        </button>
        {isMenuOpen && (
          <CountryMenu
            countries={countries}
            country={country}
            onPick={(picked) => {
              onCountryChange(picked);
              setIsMenuOpen(false);
            }}
            onClose={() => setIsMenuOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

function CountryMenu({
  countries,
  country,
  onPick,
  onClose,
}: {
  countries: ChatCountry[];
  country: ChatCountry | null;
  onPick: (country: ChatCountry | null) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const typed = query.trim().toLowerCase();
  const shown = countries.filter((c) => c.name.toLowerCase().startsWith(typed));
  // "All locations" is always the first option
  const options = [null, ...shown];
  const [active, setActive] = useState(() =>
    Math.max(0, options.findIndex((c) => c?.code === country?.code)),
  );
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active, query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Nothing starts with what was typed, so there is nothing to pick
      if (shown.length || !typed) onPick(options[active]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  const renderOption = (option: ChatCountry | null, index: number) => {
    const isChosen = option?.code === country?.code;
    return (
      <button
        key={option?.code ?? "all"}
        ref={index === active ? activeRef : undefined}
        id={`${id}-${index}`}
        type="button"
        role="option"
        aria-selected={isChosen}
        tabIndex={-1}
        onMouseMove={() => index !== active && setActive(index)}
        onClick={() => onPick(option)}
        className={cn(
          "flex h-10 w-full items-center gap-2.5 px-3 text-left text-sm text-foreground",
          index === active && "bg-muted",
        )}
      >
        {option && <Flag code={option.code} />}
        <span className="truncate">{option?.name ?? "All locations"}</span>
        {isChosen && <Check className="h-4 w-4 shrink-0 text-primary" />}
        {option && (
          <span className="ml-auto text-xs text-muted-foreground">
            {option.chats}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="absolute right-0 top-full z-30 mt-1.5 w-60 overflow-hidden rounded-lg border border-border bg-card shadow-xl sm:left-0 sm:right-auto">
      <div className="flex h-10 items-center gap-2.5 border-b border-border px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-label="Country"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={`${id}-${active}`}
          placeholder="Type a country"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            // The first match, so that Enter picks it
            setActive(e.target.value.trim() ? 1 : 0);
          }}
          onKeyDown={handleKeyDown}
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div id={id} role="listbox" aria-label="Location">
        <div className="border-b border-border">{renderOption(null, 0)}</div>
        {/* Six countries high */}
        <div className="max-h-60 overflow-y-auto overscroll-contain">
          {shown.map((option, i) => renderOption(option, i + 1))}
          {!shown.length && (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              No chats from a country starting with “{query.trim()}”
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
