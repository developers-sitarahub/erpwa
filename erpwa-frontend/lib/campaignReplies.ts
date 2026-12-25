import api from "@/lib/api";

export type ReplyKind =
  | "yes"
  | "maybe"
  | "no"
  | "other"
  | "auto"
  | "none"
  | "invalid"
  | "failed"
  | "waiting";

export interface CampaignReplies {
  id: string;
  name: string;
  total: number;
  counts: Partial<Record<ReplyKind, number>>;
  /** Button taps, one entry per button on the template. */
  answers: { label: string; count: number }[];
}

/** Someone who said yes, or typed a reply that sounds interested. */
export interface InterestedPerson {
  campaignId: string;
  conversationId: string;
  kind: "yes" | "maybe";
  text: string;
  repliedAt: string;
  company: string;
  person: string;
  phone: string;
}

export interface RepliesData {
  campaigns: CampaignReplies[];
  people: InterestedPerson[];
}

export const REPLY_LABELS: Record<ReplyKind, string> = {
  yes: "Yes",
  maybe: "Potential yes",
  no: "No",
  other: "Other reply",
  auto: "Automatic reply",
  none: "No reply",
  invalid: "Invalid number",
  failed: "Not delivered",
  waiting: "Not sent yet",
};

export const REPLY_KINDS = Object.keys(REPLY_LABELS) as ReplyKind[];

export const getReplies = async () =>
  (await api.get<RepliesData>("/campaign/replies")).data;

/** Adds up the counts of several campaigns. */
export function sumCounts(campaigns: CampaignReplies[]) {
  const counts = Object.fromEntries(REPLY_KINDS.map((kind) => [kind, 0])) as Record<
    ReplyKind,
    number
  >;
  for (const campaign of campaigns) {
    for (const kind of REPLY_KINDS) counts[kind] += campaign.counts[kind] || 0;
  }
  return counts;
}

export const formatReplyTime = (date: string) =>
  new Date(date).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Saves an Excel file with the counts and the interested people. */
export async function downloadReplies(
  campaigns: CampaignReplies[],
  people: InterestedPerson[],
) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const names = new Map(campaigns.map((c) => [c.id, c.name]));

  const interested = workbook.addWorksheet("Interested");
  interested.columns = [
    { header: "Company name", key: "company", width: 32 },
    { header: "Contact person", key: "person", width: 28 },
    { header: "Contact number", key: "phone", width: 20 },
    { header: "Answer", key: "answer", width: 16 },
    { header: "Reply", key: "text", width: 44 },
    { header: "Replied at", key: "repliedAt", width: 24 },
    { header: "Campaign", key: "campaign", width: 28 },
  ];
  for (const p of people) {
    interested.addRow({
      company: p.company,
      person: p.person,
      phone: `+${p.phone}`,
      answer: REPLY_LABELS[p.kind],
      text: p.text,
      repliedAt: formatReplyTime(p.repliedAt),
      campaign: names.get(p.campaignId),
    });
  }

  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { header: "Campaign", key: "name", width: 28 },
    { header: "People", key: "total", width: 10 },
    ...REPLY_KINDS.map((kind) => ({
      header: REPLY_LABELS[kind],
      key: kind,
      width: 16,
    })),
  ];
  for (const c of campaigns) {
    summary.addRow({ name: c.name, total: c.total, ...sumCounts([c]) });
  }
  if (campaigns.length > 1) {
    summary.addRow({
      name: "Total",
      total: campaigns.reduce((sum, c) => sum + c.total, 0),
      ...sumCounts(campaigns),
    }).font = { bold: true };
  }

  for (const sheet of [interested, summary]) {
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
  }

  const url = URL.createObjectURL(new Blob([await workbook.xlsx.writeBuffer()]));
  const link = document.createElement("a");
  link.href = url;
  link.download = `campaign-replies-${new Date().toLocaleDateString("en-CA")}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
