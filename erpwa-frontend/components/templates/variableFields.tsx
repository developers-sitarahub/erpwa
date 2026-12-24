"use client";

import { Input } from "@/components/input";
import { cn } from "@/lib/utils";
import type { VariableSource } from "@/lib/templateVariables";

const SOURCES: { value: VariableSource; label: string; hint: string }[] = [
  { value: "custom", label: "Custom", hint: "" },
  {
    value: "name",
    label: "Name",
    hint: "Uses each contact's name, or “Valued Customer” if there is none",
  },
  {
    value: "phone",
    label: "Phone",
    hint: "Uses each contact's phone number",
  },
  {
    value: "company",
    label: "Company",
    hint: "Uses each contact's company name, or “Valued Customer” if there is none",
  },
];

interface Props {
  keys: string[];
  values: string[];
  sources: VariableSource[];
  onValuesChange: (values: string[]) => void;
  onSourcesChange: (sources: VariableSource[]) => void;
}

/** One row per template blank: where its value comes from, and the value. */
export default function VariableFields({
  keys,
  values,
  sources,
  onValuesChange,
  onSourcesChange,
}: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 bg-muted/5 p-4 rounded-xl border border-border/50">
      {keys.map((key, i) => {
        const source = sources[i] ?? "custom";
        const label = `{{${key}}}`;
        return (
          <div key={key} className="space-y-1.5">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {label}
              </span>
              <div
                role="group"
                aria-label={`Value source for ${label}`}
                className="flex bg-muted rounded-md p-0.5"
              >
                {SOURCES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={source === option.value}
                    onClick={() =>
                      onSourcesChange(
                        keys.map((_, j) =>
                          j === i ? option.value : (sources[j] ?? "custom"),
                        ),
                      )
                    }
                    className={cn(
                      "px-2 py-1 text-xs rounded-sm transition-colors",
                      source === option.value
                        ? "bg-background shadow-sm text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {source === "custom" ? (
              <Input
                className="bg-background h-9"
                aria-label={`Value for ${label}`}
                placeholder={`Value for ${label}`}
                value={values[i] ?? ""}
                onChange={(e) =>
                  onValuesChange(
                    keys.map((_, j) =>
                      j === i ? e.target.value : (values[j] ?? ""),
                    ),
                  )
                }
              />
            ) : (
              <p className="px-3 py-2 rounded-md border bg-muted/20 text-sm text-muted-foreground">
                {SOURCES.find((option) => option.value === source)?.hint}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
