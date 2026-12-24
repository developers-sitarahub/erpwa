import prisma from "../prisma.js";
import { logActivity } from "./activityLog.service.js";
import { getLeadName } from "../utils/leadName.js";
import {
  cleanNumber,
  findLeadByNumber,
  lacksCountryCode,
  MISSING_COUNTRY_CODE,
} from "../utils/phoneNumber.js";

class LeadService {
  static async create(user, data) {
    if (!data.phoneNumber) {
      throw new Error("phoneNumber is required");
    }
    const vendorId = user.vendorId;
    const phoneNumber = cleanNumber(data.phoneNumber);
    if (!phoneNumber) {
      throw new Error("phoneNumber is not valid");
    }
    if (lacksCountryCode(phoneNumber)) throw new Error(MISSING_COUNTRY_CODE);
    await findLeadByNumber(vendorId, phoneNumber); // Corrects a short number

    const lead = await prisma.lead.upsert({
      where: {
        vendorId_phoneNumber: {
          vendorId,
          phoneNumber,
        },
      },
      update: {
        ...(data.companyName !== undefined && {
          companyName: data.companyName,
        }),
        ...(data.email !== undefined && { email: data.email }),
        ...(data.city !== undefined && { city: data.city }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.subcategory !== undefined && {
          subcategory: data.subcategory,
        }),
        ...(data.whatsappOptIn !== undefined && {
          whatsappOptIn: data.whatsappOptIn,
        }),
        // 🔒 ROLE-BASED: Auto-assign if salesperson is updating unassigned
        ...(user.role === "sales" && { salesPersonName: user.name }),
        updatedAt: new Date(),
      },

      create: {
        vendorId,
        companyName: data.companyName ?? null,
        email: data.email ?? null,
        phoneNumber,
        city: data.city ?? null,
        // category: data.category ?? "standard", // Not in schema, skipping to avoid crash
        // subcategory: data.subcategory ?? null, // Not in schema, skipping
        whatsappOptIn: data.whatsappOptIn ?? true,
        optInSource: "manual",
        optInAt: new Date(),
        status: "new",
        // 🔒 ROLE-BASED: Auto-assign if salesperson is creating
        ...(user.role === "sales" && { salesPersonName: user.name }),
      },
    });

    // 🔥 Ensure conversation exists
    const existingConv = await prisma.conversation.findUnique({
      where: { vendorId_leadId: { vendorId, leadId: lead.id } }
    });

    if (!existingConv) {
      // Must dynamically import to avoid circular dependency issues if any, or static import at top
      const { enforceConversationLimit } = await import("../utils/subscription.js");
      await enforceConversationLimit(vendorId);
    }

    await prisma.conversation.upsert({
      where: {
        vendorId_leadId: {
          vendorId,
          leadId: lead.id,
        },
      },
      update: {},
      create: {
        vendorId,
        leadId: lead.id,
        channel: "whatsapp",
        isOpen: true,
        initiatedBy: "vendor",
      },
    });

    // 🔥 Log Activity
    await logActivity({
      vendorId,
      type: "Lead",
      event: "Lead Created",
      status: "success",
      phoneNumber: lead.phoneNumber,
      payload: {
        leadId: lead.id,
        source: "manual",
        salesPerson: lead.salesPersonName,
      },
    });

    return lead;
  }

  static async list(user, query = {}) {
    const {
      search,
      status,
      category,
      subcategory,
      city,
      limit = 50,
      offset = 0,
    } = query;
    const vendorId = user.vendorId;

    const where = {
      vendorId,
      deletedAt: null,
      ...(status && { status }),
      // ...(category && { category }), // Not in schema
      // ...(subcategory && { subcategory }), // Not in schema
      ...(city && { city }),
      ...(search && {
        OR: [
          { companyName: { contains: search, mode: "insensitive" } },
          { whatsappName: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { phoneNumber: { contains: search } },
        ],
      }),
    };

    // 🔒 ROLE-BASED FILTERING
    if (user.role === "sales") {
      where.salesPersonName = user.name;
    }

    return prisma.lead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Number(limit),
      skip: Number(offset),
    });
  }

  static async getById(user, id) {
    const vendorId = user.vendorId;
    const where = { id, vendorId, deletedAt: null };

    // 🔒 ROLE-BASED FILTERING
    if (user.role === "sales") {
      where.salesPersonName = user.name;
    }

    return prisma.lead.findFirst({
      where,
    });
  }

  static async update(user, id, data) {
    const vendorId = user.vendorId;
    const where = { id, vendorId, deletedAt: null };

    // 🔒 ROLE-BASED PROTECTION
    if (user.role === "sales") {
      where.salesPersonName = user.name;
    }

    // Check if salesperson is allowed to update this lead
    const existingLead = await prisma.lead.findFirst({ where });
    if (!existingLead) {
      throw new Error("Lead not found or unauthorized");
    }

    const updatedLead = await prisma.lead.update({
      where: { id },
      data: {
        companyName: data.companyName ?? undefined,
        email: data.email ?? undefined,
        city: data.city ?? undefined,
        // category: data.category ?? undefined,
        // subcategory: data.subcategory ?? undefined,
        status: data.status ?? undefined,
        whatsappOptIn:
          data.whatsappOptIn !== undefined ? data.whatsappOptIn : undefined,
        blockedAt: data.blockedAt ?? undefined,
        updatedAt: new Date(),
      },
    });

    // 🔥 Log Activity if status changed
    if (data.status && data.status !== existingLead.status) {
      await logActivity({
        vendorId,
        type: "Lead",
        event: "Status Updated",
        status: data.status,
        phoneNumber: existingLead.phoneNumber,
        payload: {
          leadId: id,
          oldStatus: existingLead.status,
          newStatus: data.status,
          updatedBy: user.name,
          companyName: getLeadName(existingLead),
        },
      });
    }

    return updatedLead;
  }

  static async delete(user, id) {
    const vendorId = user.vendorId;
    const where = { id, vendorId };

    // 🔒 ROLE-BASED PROTECTION
    if (user.role === "sales") {
      where.salesPersonName = user.name;
    }

    const existingLead = await prisma.lead.findFirst({ where });
    if (!existingLead) {
      throw new Error("Lead not found or unauthorized");
    }

    const deletedLead = await prisma.lead.delete({
      where: { id },
    });
    console.log(`Hard deleted lead with ID ${id}:`, deletedLead);
    return deletedLead;
  }
}

export default LeadService;
