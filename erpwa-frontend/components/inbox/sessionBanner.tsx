"use client";

import { Clock, AlertCircle } from "lucide-react";

export default function SessionBanner({
  isSessionActive,
  remainingTime,
}: {
  isSessionActive: boolean;
  remainingTime: string | null;
}) {
  return (
    <div className="flex-shrink-0 z-30">
      {isSessionActive && remainingTime ? (
        <div className="bg-notice text-notice-foreground border-b border-border px-3 sm:px-4 py-2 sm:py-2.5 flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span className="text-[10px] sm:text-xs font-medium">
            24-hour window expires in {remainingTime}
          </span>
        </div>
      ) : (
        <div className="bg-notice-closed text-notice-closed-foreground border-b border-border px-3 sm:px-4 py-2 sm:py-2.5 flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span className="text-[10px] sm:text-xs">
            24-hour window closed. Send a template to restart.
          </span>
        </div>
      )}
    </div>
  );
}
