/**
 * Keeps a copy of every message webhook until its messages are confirmed in the
 * database. Meta sends each one once, so a failed save or a restart halfway
 * would otherwise lose it. Copies that couldn't be saved are tried again.
 */
import prisma from "../prisma.js";

const BACKUP_EVENT = "webhook_backup";
const WAITING_MEDIA_EVENT = "history_media_waiting";
const MESSAGE_FIELDS = ["smb_message_echoes", "history", "smb_app_state_sync"];
const MEDIA_TYPES = ["image", "video", "audio", "document", "sticker"];

const MAX_ATTEMPTS = 10;
const FIRST_RETRY_MS = 5 * 60 * 1000; // Doubles after every attempt
const KEEP_MS = 30 * 24 * 60 * 60 * 1000; // Meta deletes its files after 30 days
const CHUNK = 1000;

/** Backups being handled right now, so the retry leaves them alone. */
const active = new Set();

/**
 * One unit of work per change, and per customer message, so one failure can't
 * take the rest of the webhook with it.
 */
export function splitWebhook(body) {
  const units = [];
  for (const entry of body?.entry || []) {
    for (const { field, value } of entry.changes || []) {
      const unit = { wabaId: entry.id, field, value };
      const isLiveBatch =
        !MESSAGE_FIELDS.includes(field) && value?.messages?.length > 1;
      if (!isLiveBatch) {
        units.push(unit);
        continue;
      }
      const { messages, statuses, ...rest } = value;
      for (const msg of messages) {
        units.push({ ...unit, value: { ...rest, messages: [msg] } });
      }
      if (statuses?.length) units.push({ ...unit, value: { ...rest, statuses } });
    }
  }
  return units;
}

/** Saves copies before anything else happens. Throws when that isn't possible. */
export async function backUpUnits(units, signed) {
  for (const unit of units) {
    unit.signed = signed;
    if (!MESSAGE_FIELDS.includes(unit.field) && !unit.value?.messages?.length) {
      continue; // No message content, such as a delivery status
    }
    const { wabaId, field, value } = unit;
    const row = await prisma.activityLog.create({
      data: {
        vendorId: null,
        type: "webhook",
        event: BACKUP_EVENT,
        status: "pending",
        processingMs: 0, // Counts the attempts
        payload: { wabaId, field, value, signed },
      },
    });
    unit.backupId = row.id;
    unit.attempts = 0;
    active.add(row.id);
  }
}

/** Compares Meta's message IDs with the database. Returns what is missing. */
async function findUnsaved(value) {
  const messages = [
    ...(value?.messages || []),
    ...(value?.message_echoes || []),
    ...(value?.history || []).flatMap((chunk) =>
      (chunk.threads || []).flatMap((thread) => thread.messages || []),
    ),
    // Edits and deletions change another message instead of being one
  ].filter((m) => m?.id && !["edit", "revoke"].includes(m.type));

  const missing = [];
  for (let i = 0; i < messages.length; i += CHUNK) {
    const part = messages.slice(i, i + CHUNK);
    const ids = part.map((m) => m.id);
    const [saved, waiting] = await Promise.all([
      prisma.message.findMany({
        where: { whatsappMessageId: { in: ids } },
        select: { whatsappMessageId: true, media: { select: { id: true } } },
      }),
      prisma.activityLog.findMany({
        where: { event: WAITING_MEDIA_EVENT, messageId: { in: ids } },
        select: { messageId: true },
      }),
    ]);
    const files = new Map(saved.map((m) => [m.whatsappMessageId, m.media]));
    const isWaiting = new Set(waiting.map((r) => r.messageId));

    for (const m of part) {
      if (isWaiting.has(m.id)) continue;
      if (!files.has(m.id)) missing.push(`message ${m.id}`);
      else if (
        MEDIA_TYPES.includes(m.type) &&
        m[m.type]?.id &&
        files.get(m.id)?.length === 0
      ) {
        missing.push(`file of ${m.id}`);
      }
    }
  }
  return missing;
}

/**
 * Handles a unit and removes its backup once everything in it is confirmed.
 * `handle` returns "ignored" for data we don't keep and "failed" for errors.
 */
export async function runUnit(unit, handle) {
  try {
    const outcome = await handle(unit);
    if (!unit.backupId) return;

    if (outcome !== "ignored") {
      const missing = await findUnsaved(unit.value);
      if (missing.length) {
        throw new Error(`Not saved (${missing.length}): ${missing.slice(0, 3).join(", ")}`);
      }
      if (outcome === "failed") throw new Error("Processing failed");
    }
    await prisma.activityLog.deleteMany({ where: { id: unit.backupId } });
  } catch (err) {
    console.error(`⚠️ [Backup] ${unit.field} kept for another try:`, err.message);
    if (!unit.backupId) return;
    const attempts = unit.attempts + 1;
    await prisma.activityLog
      .updateMany({
        where: { id: unit.backupId },
        data: {
          processingMs: attempts,
          status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          error: err.message.slice(0, 500),
        },
      })
      .catch((e) => console.error("[Backup] Update failed:", e.message));
  } finally {
    active.delete(unit.backupId);
  }
}

let isRetrying = false;

/** Tries unsaved backups again, also those cut off by a restart. */
export async function retryBackups(handle) {
  if (isRetrying) return;
  isRetrying = true;
  try {
    const rows = await prisma.activityLog.findMany({
      where: { type: "webhook", event: BACKUP_EVENT, status: "pending" },
      select: { id: true, createdAt: true, processingMs: true },
      orderBy: { createdAt: "asc" },
    });
    for (const { id, createdAt, processingMs } of rows) {
      const attempts = processingMs || 0;
      const isDue = Date.now() - createdAt.getTime() >= FIRST_RETRY_MS * 2 ** attempts;
      if (!isDue || active.has(id)) continue;

      const row = await prisma.activityLog.findUnique({ where: { id } });
      if (!row) continue;
      active.add(id);
      await runUnit({ ...row.payload, backupId: id, attempts, isRetry: true }, handle);
    }
    await prisma.activityLog.deleteMany({
      where: {
        type: "webhook",
        event: BACKUP_EVENT,
        createdAt: { lt: new Date(Date.now() - KEEP_MS) },
      },
    });
  } catch (err) {
    console.error("[Backup] Retry failed:", err.message);
  } finally {
    isRetrying = false;
  }
}
