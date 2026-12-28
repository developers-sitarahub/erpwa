"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { formatPhone, getPhoneInfo } from "@/lib/phoneNumber";
import { cn } from "@/lib/utils";

type Phone = string | number | null | undefined;

/** The flag of a phone number's country. Hovering names the country. */
export function CountryFlag({
  phone,
  hasTooltip = true,
}: {
  phone: Phone;
  /** Off in chat lists, where it would cover the messages. */
  hasTooltip?: boolean;
}) {
  const [tooltip, setTooltip] = useState<{ left: number; top: number } | null>(
    null,
  );
  const { country, countryName } = getPhoneInfo(String(phone ?? ""));
  if (!country) return null;

  return (
    <span
      className="inline-flex shrink-0"
      onMouseEnter={(e) => {
        if (!hasTooltip) return;
        const { left, bottom } = e.currentTarget.getBoundingClientRect();
        setTooltip({ left, top: bottom + 6 });
      }}
      onMouseLeave={() => setTooltip(null)}
    >
      {/* Windows has no flag emoji, so flags are pictures */}
      <img
        src={`/flags/${country}.svg`}
        alt={countryName!}
        width={18}
        height={12}
        loading="lazy"
        className="h-3 w-[18px] rounded-[2px] object-cover"
      />
      {tooltip &&
        // Outside the page's scrolling boxes, which would cut it off
        createPortal(
          <span
            role="tooltip"
            style={tooltip}
            className="pointer-events-none fixed z-[200] rounded-md bg-black/90 px-2.5 py-1.5 text-xs font-medium text-white shadow-xl dark:border dark:border-slate-700 dark:bg-slate-800"
          >
            {countryName}
          </span>,
          document.body,
        )}
    </span>
  );
}

/** A phone number with "+" and its country's flag, for where no name is shown. */
export default function PhoneNumber({
  phone,
  className,
}: {
  phone: Phone;
  className?: string;
}) {
  if (!phone) return <span className={className}>--</span>;
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}
    >
      <CountryFlag phone={phone} />
      {formatPhone(String(phone))}
    </span>
  );
}
