/** Keeps template statuses and categories the same as on Meta. */
import fetch from "node-fetch";
import prisma from "../prisma.js";
import { decrypt } from "../utils/encryption.js";
import { logActivity } from "./activityLog.service.js";

const CATEGORIES = ["MARKETING", "UTILITY", "AUTHENTICATION"];

/** All templates of a WhatsApp account on Meta, or null when Meta refuses. */
export async function fetchMetaTemplates(vendor, name) {
  const token = decrypt(vendor.whatsappAccessToken);
  const templates = [];
  let after = "";
  do {
    const query = new URLSearchParams({
      fields: "id,name,language,status,category,rejected_reason",
      limit: "100",
      ...(name && { name }),
      ...(after && { after }),
    });
    const resp = await fetch(
      `https://graph.facebook.com/v25.0/${vendor.whatsappBusinessId}/message_templates?${query}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!resp.ok) return null;
    const page = await resp.json();
    templates.push(...(page.data || []));
    after = page.paging?.next ? page.paging.cursors?.after : "";
  } while (after);
  return templates;
}

/** Meta searches names loosely, so compare the full name and language. */
export const findMetaTemplate = (metaTemplates, { metaId, language }, name) =>
  metaTemplates.find((m) => m.id === metaId) ||
  metaTemplates.find((m) => m.name === name && m.language === language);

/** Takes over Meta's category, which decides the price. Returns true if it changed. */
export async function applyMetaCategory(template, metaCategory) {
  const category = metaCategory?.toUpperCase();
  if (!CATEGORIES.includes(category)) return false;

  const { count } = await prisma.template.updateMany({
    where: { id: template.id, category: { not: category } },
    data: { category },
  });
  if (!count) return false;

  await logActivity({
    vendorId: template.vendorId,
    type: "Template",
    event: "Category Changed by Meta",
    status: "success",
    category,
    payload: {
      templateId: template.id,
      name: template.metaTemplateName,
      from: template.category,
      to: category,
    },
  });
  return true;
}

/**
 * Compares our templates with Meta. Drafts are left alone: their category is
 * still the user's choice.
 *
 * @param {object} where Which TemplateLanguage rows to check
 * @param {boolean} withStatus Also take over the status
 * @returns {Promise<{changed: number, isComplete: boolean}>} How many templates
 *   changed, and whether every WhatsApp account could be read
 */
async function syncTemplates(where, withStatus) {
  const rows = await prisma.templateLanguage.findMany({
    where,
    include: { template: { include: { vendor: true } } },
  });

  const changed = new Set();
  let isComplete = true;

  // One request per WhatsApp account of a vendor
  const byVendor = new Map();
  for (const row of rows) {
    const { vendor } = row.template;
    if (!vendor.whatsappAccessToken || !vendor.whatsappBusinessId) {
      isComplete = false;
      continue;
    }
    if (!byVendor.has(vendor.id)) byVendor.set(vendor.id, { vendor, rows: [] });
    byVendor.get(vendor.id).rows.push(row);
  }

  for (const { vendor, rows } of byVendor.values()) {
    try {
      const metaTemplates = await fetchMetaTemplates(vendor);
      if (!metaTemplates) {
        isComplete = false;
        continue;
      }

      for (const row of rows) {
        const { template } = row;
        const meta = findMetaTemplate(metaTemplates, row, template.metaTemplateName);
        if (!meta) continue;

        const status = meta.status.toLowerCase();
        if (withStatus && status !== row.metaStatus) {
          await prisma.templateLanguage.update({
            where: { id: row.id },
            data: { metaStatus: status, metaReason: meta.rejected_reason || null },
          });
          await prisma.template.update({
            where: { id: template.id },
            data: { status },
          });
          changed.add(template.id);
        }
        if (await applyMetaCategory(template, meta.category)) {
          changed.add(template.id);
        }
      }
    } catch (err) {
      console.error(`Template sync failed for vendor ${vendor.id}:`, err.message);
      isComplete = false;
    }
  }
  return { changed: changed.size, isComplete };
}

/** Templates waiting for Meta's decision. */
export const syncTemplateStatuses = () =>
  syncTemplates({ metaStatus: "pending", metaId: { not: null } }, true);

/** All submitted templates, as Meta can change a category at any time. */
export const syncTemplateCategories = () =>
  syncTemplates(
    { metaId: { not: null }, template: { status: { notIn: ["draft", "rejected"] } } },
    false,
  );

/** All submitted templates of one vendor, when someone asks for it. */
export const syncVendorTemplates = (vendorId) =>
  syncTemplates(
    { metaId: { not: null }, template: { vendorId, status: { not: "draft" } } },
    true,
  );

/** One template, right after Meta reports a change to it. */
export const syncChangedTemplate = (whatsappBusinessId, name, withStatus) =>
  syncTemplates(
    {
      metaId: { not: null },
      template: {
        metaTemplateName: name,
        status: { not: "draft" },
        vendor: { whatsappBusinessId },
      },
    },
    withStatus,
  );
