"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";
import { formatMoney } from "@/lib/money";

export interface TemplateCostInfo {
  spent: number;
  delivered: number;
  currency: string;
  prices: { market: string; price: number }[];
}

/** Costs by template ID, loaded again when a template or its category changes. */
export function useTemplateCosts(templates: { id: string; category: string }[]) {
  const [costs, setCosts] = useState<Record<string, TemplateCostInfo>>({});
  const key = templates.map((t) => `${t.id}:${t.category}`).join();

  useEffect(() => {
    if (!key) return;
    let isCurrent = true;
    api
      .get("/vendor/templates/costs")
      .then((res) => isCurrent && setCosts(res.data))
      .catch((error) => console.error("Failed to load template costs", error));
    return () => {
      isCurrent = false;
    };
  }, [key]);

  return costs;
}

export function TemplateCost({ cost }: { cost?: TemplateCostInfo }) {
  if (!cost) return null;
  return (
    <div className="space-y-1 text-xs">
      {cost.delivered > 0 && (
        <p className="text-muted-foreground">
          <span className="font-semibold text-foreground">
            {formatMoney(cost.spent, cost.currency)}
          </span>{" "}
          spent · {cost.delivered.toLocaleString("en-IN")} delivered
        </p>
      )}
      <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
        <li>Per message:</li>
        {cost.prices.map(({ market, price }) => (
          <li key={market}>
            {market} {formatMoney(price, "INR", 4)}
          </li>
        ))}
      </ul>
    </div>
  );
}
