"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/money";
import { whatsappAnalyticsAPI } from "@/lib/whatsappAnalyticsApi";

interface RateCard {
  from: string; // "2027-01"
  rates: Record<string, (number | null)[]>;
}

interface PriceList {
  categories: string[];
  current: RateCard;
  next: RateCard | null;
}

const COLUMNS = ["marketing", "utility", "authentication", "service"];

const formatMonth = (month: string) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** Meta's price per delivered message in every country. */
export default function WhatsappPrices() {
  const [list, setList] = useState<PriceList | null>(null);
  const [failed, setFailed] = useState(false);
  const [showNext, setShowNext] = useState(false);

  useEffect(() => {
    whatsappAnalyticsAPI
      .getPrices()
      .then((res) => setList(res.data.data))
      .catch(() => setFailed(true));
  }, []);

  if (failed) {
    return <p className="text-sm text-muted-foreground">Couldn&apos;t load the prices.</p>;
  }
  if (!list) return <p className="text-sm text-muted-foreground">Loading prices...</p>;

  const card = showNext && list.next ? list.next : list.current;

  return (
    <div className="space-y-4">
      {list.next && (
        <div className="flex flex-wrap gap-2">
          {[list.current, list.next].map((option) => (
            <button
              key={option.from}
              type="button"
              aria-pressed={option === card}
              onClick={() => setShowNext(option === list.next)}
              className={`rounded-md border px-3 py-1.5 text-sm transition-colors ${
                option === card
                  ? "border-primary bg-primary/10 font-medium text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              From {formatMonth(option.from)}
            </button>
          ))}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="px-3 py-2 text-left font-medium">Country</th>
              {COLUMNS.map((column) => (
                <th key={column} className="px-3 py-2 text-right font-medium capitalize">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(card.rates).map(([market, prices]) => (
              <tr key={market} className="border-b border-border/50">
                <td className="px-3 py-2 text-foreground">{market}</td>
                {COLUMNS.map((column) => (
                  <td key={column} className="px-3 py-2 text-right">
                    {formatMoney(prices[list.categories.indexOf(column)] ?? 0, "INR", 4)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
