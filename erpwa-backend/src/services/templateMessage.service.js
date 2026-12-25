import prisma from "../prisma.js";
import { fillTemplateText } from "../utils/templateVariables.js";

/** Adds the header, text and buttons of the template to messages sent from one. */
export async function addTemplateDetails(messages) {
  // ✅ ENRICH: Fetch template details for template messages
  const templateIds = new Set();
  messages.forEach((m) => {
    if (m.messageType === "template" && m.outboundPayload?.templateId) {
      templateIds.add(m.outboundPayload.templateId);
    }
  });

  let templatesMap = new Map();
  if (templateIds.size > 0) {
    const templates = await prisma.template.findMany({
      where: { id: { in: Array.from(templateIds) } },
      include: {
        languages: true,
        buttons: true,
        media: true,
        carouselCards: { orderBy: { position: "asc" } },
        catalogProducts: { orderBy: { position: "asc" } }, // ✅ Include catalog products
      },
    });
    templates.forEach((t) => templatesMap.set(t.id, t));
  }

  // Map messages to include template details in outboundPayload
  return messages.map((m) => {
    if (m.messageType !== "template" || !m.outboundPayload?.templateId) {
      return m;
    }

    const tmpl = templatesMap.get(m.outboundPayload.templateId);
    if (!tmpl) return m;

    const langCode = m.outboundPayload.language || "en_US";
    const tmplLang =
      tmpl.languages.find((l) => l.language === langCode) ||
      tmpl.languages[0];

    // Resolve Header
    let header = null;
    if (tmplLang?.headerType && tmplLang.headerType !== "NONE") {
      if (tmplLang.headerType === "TEXT") {
        header = {
          type: "TEXT",
          text: tmplLang.headerText,
        };
      } else {
        // Media Header (Image, Video, Document)
        const media =
          tmpl.media.find((med) => med.language === langCode) ||
          tmpl.media[0];

        if (media) {
          header = {
            type: tmplLang.headerType, // IMAGE, VIDEO, DOCUMENT
            mediaUrl: media.s3Url,
          };
        }
      }
    }

    // Resolve Body
    let bodyText = tmplLang?.body || "";
    if (
      m.outboundPayload.bodyVariables &&
      Array.isArray(m.outboundPayload.bodyVariables)
    ) {
      bodyText = fillTemplateText(bodyText, m.outboundPayload.bodyVariables);
    }

    const templateObj = {
      header, // ✅ Added Header
      body: {
        type: "TEXT",
        text: bodyText,
      },
      footer: tmplLang?.footerText || null,
      buttons: tmpl.buttons.map((b) => ({
        type: b.type,
        text: b.text,
        value: b.value,
      })),
      templateType: tmpl.templateType || "standard",
      carouselCards: tmpl.carouselCards,
      catalogProducts: tmpl.catalogProducts, // ✅ Add Catalog Products
    };

    return {
      ...m,
      template: templateObj, // 🚀 LIFT TO TOP LEVEL for frontend convenience
      outboundPayload: {
        ...m.outboundPayload,
        template: templateObj,
      },
    };
  });
}
