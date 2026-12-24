"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/authContext";
import { formatMoney } from "@/lib/money";
import { whatsappAnalyticsAPI } from "@/lib/whatsappAnalyticsApi";

/** Everything spent on WhatsApp, including templates sent outside campaigns. */
export default function WhatsappTotal({ refreshKey }: { refreshKey: number }) {
  const vendorId = useAuth().user?.vendorId;
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    if (!vendorId) return;
    whatsappAnalyticsAPI
      .getBillingSummary(vendorId)
      .then((res) => setTotal(res.data.data.totalMetaCost))
      .catch((error) => console.error("Failed to load the total cost", error));
  }, [vendorId, refreshKey]);

  if (total === null) return null;
  return (
    <Link
      href="/admin/insights"
      className="shrink-0 rounded-lg border border-border bg-card px-4 py-2 hover:border-primary/40 transition-colors"
    >
      <span className="block text-xs text-muted-foreground">
        Total WhatsApp cost, before tax
      </span>
      <span className="block text-xl font-semibold text-foreground">
        {formatMoney(total)}
      </span>
    </Link>
  );
}
