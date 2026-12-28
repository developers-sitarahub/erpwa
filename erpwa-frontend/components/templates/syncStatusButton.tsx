"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "react-toastify";
import api from "@/lib/api";
import { getErrorMessage } from "@/lib/errorMessage";

/** Gets the latest status of every submitted template from Meta. */
export default function SyncStatusButton({
  onSynced,
}: {
  onSynced: () => Promise<void>;
}) {
  const [isSyncing, setIsSyncing] = useState(false);

  const sync = async () => {
    setIsSyncing(true);
    try {
      const { data } = await api.post<{ changed: number }>(
        "/vendor/templates/sync-status",
      );
      await onSynced();
      toast.success(
        data.changed
          ? `${data.changed} ${data.changed === 1 ? "template" : "templates"} updated`
          : "All templates are up to date",
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't sync with Meta. Please try again."));
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <button
      type="button"
      onClick={sync}
      disabled={isSyncing}
      aria-label="Sync status"
      title="Get the latest status of all templates from Meta"
      className="mb-2 ml-auto flex shrink-0 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
    >
      <RefreshCw className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`} />
      <span className="hidden sm:inline">
        {isSyncing ? "Syncing" : "Sync status"}
      </span>
    </button>
  );
}
