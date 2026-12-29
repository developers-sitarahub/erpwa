"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Download, MessageCircle } from "lucide-react";
import { toast } from "react-toastify";
import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import PhoneNumber from "@/components/phoneNumber";
import { Select } from "@/components/select";
import {
  downloadReplies,
  formatReplyTime,
  getReplies,
  REPLY_KINDS,
  REPLY_LABELS,
  sumCounts,
  type CampaignReplies as Campaign,
  type RepliesData,
} from "@/lib/campaignReplies";

const REFRESH_MS = 60_000;
const FILTERS = ["all", "yes", "maybe"] as const;

function ButtonAnswers({ answers }: { answers: Campaign["answers"] }) {
  const taps = answers.reduce((sum, a) => sum + a.count, 0);
  return (
    <Card className="space-y-4">
      <h2 className="font-semibold text-foreground">Button answers</h2>
      {answers.map(({ label, count }) => {
        const share = taps ? Math.round((count / taps) * 100) : 0;
        return (
          <div key={label} className="space-y-1.5">
            <div className="flex justify-between gap-4 text-sm">
              <span className="text-foreground">{label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {count} ({share}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div className="h-full bg-primary" style={{ width: `${share}%` }} />
            </div>
          </div>
        );
      })}
    </Card>
  );
}

function Replies({ basePath }: { basePath: "" | "/admin" }) {
  const router = useRouter();
  const campaignId = useSearchParams().get("campaign") || "";
  const [data, setData] = useState<RepliesData | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const load = () => {
      if (document.hidden) return;
      getReplies()
        .then((replies) => {
          setData(replies);
          setFailed(false);
        })
        .catch((error) => {
          console.error("Failed to load campaign replies", error);
          setFailed(true);
        });
    };
    load();
    const interval = setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const campaigns = (data?.campaigns || []).filter(
    (c) => !campaignId || c.id === campaignId,
  );
  const names = new Map(data?.campaigns.map((c) => [c.id, c.name]));
  const interested = (data?.people || []).filter(
    (p) => !campaignId || p.campaignId === campaignId,
  );
  const people = interested.filter((p) => filter === "all" || p.kind === filter);
  const counts = sumCounts(campaigns);

  // The same button on several campaigns counts as one answer
  const answers = new Map<string, number>();
  for (const { label, count } of campaigns.flatMap((c) => c.answers)) {
    answers.set(label, (answers.get(label) || 0) + count);
  }

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadReplies(campaigns, interested);
    } catch (error) {
      console.error("Failed to create the Excel file", error);
      toast.error("Couldn't create the Excel file. Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex-1 overflow-auto p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href={`${basePath}/campaigns`}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="w-4 h-4" />
              Campaigns
            </Link>
            <h1 className="text-3xl font-bold text-foreground">Campaign replies</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <div className="w-full sm:w-64">
              <Select
                aria-label="Campaign"
                className="pr-10"
                value={campaignId}
                onChange={(e) =>
                  router.replace(
                    `${basePath}/campaigns/replies${e.target.value ? `?campaign=${e.target.value}` : ""}`,
                  )
                }
              >
                <option value="">All campaigns</option>
                {data?.campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button onClick={handleDownload} disabled={!campaigns.length || downloading}>
              <Download className="w-4 h-4" />
              {downloading ? "Preparing..." : "Excel"}
            </Button>
          </div>
        </div>

        {!data ? (
          <div className="flex justify-center p-8 text-muted-foreground">
            {failed ? (
              "Couldn't load the replies. Please refresh the page."
            ) : (
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            )}
          </div>
        ) : !campaigns.length ? (
          <p className="text-center py-10 text-muted-foreground">
            Nothing has been sent yet.
          </p>
        ) : (
          <>
            <div className={`grid gap-4 ${answers.size ? "lg:grid-cols-2" : ""}`}>
              {answers.size > 0 && (
                <ButtonAnswers
                  answers={[...answers].map(([label, count]) => ({ label, count }))}
                />
              )}
              <Card>
                <h2 className="mb-4 font-semibold text-foreground">
                  {campaigns.reduce((sum, c) => sum + c.total, 0)} people
                </h2>
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {REPLY_KINDS.filter((kind) => kind !== "waiting" || counts.waiting).map(
                    (kind) => (
                      <div key={kind} className="flex flex-col-reverse">
                        <dt className="text-sm text-muted-foreground">
                          {REPLY_LABELS[kind]}
                        </dt>
                        <dd className="text-xl font-semibold tabular-nums text-foreground">
                          {counts[kind]}
                        </dd>
                      </div>
                    ),
                  )}
                </dl>
              </Card>
            </div>

            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="font-semibold text-foreground">Interested people</h2>
                <div className="flex gap-1">
                  {FILTERS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                      className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                        filter === f
                          ? "bg-secondary text-secondary-foreground font-medium"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {f === "all" ? "All" : REPLY_LABELS[f]}
                    </button>
                  ))}
                </div>
              </div>
              {people.length ? (
                <div className="relative overflow-x-auto">
                  <table className="w-full min-w-[900px] text-sm text-left">
                    <thead className="bg-muted text-muted-foreground">
                      <tr>
                        {["Company name", "Contact person", "Contact number", "Answer", "Reply", "Replied at"].map(
                          (heading) => (
                            <th key={heading} className="px-4 py-3 font-medium">
                              {heading}
                            </th>
                          ),
                        )}
                        <th className="px-4 py-3">
                          <span className="sr-only">Chat</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {people.map((p) => (
                        <tr key={p.campaignId + p.conversationId} className="align-top">
                          <td className="px-4 py-3 font-medium text-foreground">
                            {p.company || "-"}
                          </td>
                          <td className="px-4 py-3">{p.person || "-"}</td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            <PhoneNumber phone={p.phone} />
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <Badge variant={p.kind === "yes" ? "success" : "warning"}>
                              {REPLY_LABELS[p.kind]}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 max-w-xs">
                            <span className="line-clamp-3 break-words">{p.text}</span>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            <span className="whitespace-nowrap">
                              {formatReplyTime(p.repliedAt)}
                            </span>
                            {!campaignId && (
                              <span className="block text-xs">{names.get(p.campaignId)}</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`${basePath}/inbox?chatId=${p.conversationId}`}
                              aria-label={`Open chat with ${p.person || p.company || p.phone}`}
                              title="Open chat"
                              className="inline-flex text-primary hover:text-primary/80"
                            >
                              <MessageCircle className="w-5 h-5" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-center py-10 text-muted-foreground">
                  No interested replies yet.
                </p>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

/** Who answered the campaigns, with contact details of interested people. */
export default function CampaignReplies({ basePath }: { basePath: "" | "/admin" }) {
  return (
    <Suspense>
      <Replies basePath={basePath} />
    </Suspense>
  );
}
