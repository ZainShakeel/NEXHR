import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export const ASSET_CATEGORIES = ["Laptop", "Desktop", "Monitor", "Mobile phone", "Tablet", "SIM card", "Keyboard / mouse", "Headset", "Printer", "Networking", "Furniture", "Vehicle", "Access card", "Software licence", "Other"];
export const ASSET_CONDITIONS = ["New", "Good", "Fair", "Damaged"];
export const ASSET_STATUSES = ["AVAILABLE", "ASSIGNED", "IN_REPAIR", "RETIRED"] as const;
export const TAG_PREFIX = "AST-";
/** Employees who can be given an asset. */
export const ASSIGNABLE = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] as const;

/** Suggests the next free tag in the AST-0001 sequence. */
export async function nextAssetTag(companyId: string): Promise<string> {
  const tags = await db.asset.findMany({ where: { companyId, tag: { startsWith: TAG_PREFIX } }, select: { tag: true } });
  const max = tags.reduce((m, t) => { const n = /^AST-(\d+)$/.exec(t.tag); return n ? Math.max(m, parseInt(n[1], 10)) : m; }, 0);
  return `${TAG_PREFIX}${String(max + 1).padStart(4, "0")}`;
}

/** Filter for the inventory list and its CSV export. */
export function assetFilter(companyId: string, sp: Record<string, string | undefined>): Prisma.AssetWhereInput {
  const q = (sp.q ?? "").trim();
  const status = (ASSET_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status : undefined;
  return {
    companyId, status, category: sp.category || undefined,
    ...(q ? {
      OR: [
        { name: { contains: q, mode: "insensitive" } }, { tag: { contains: q, mode: "insensitive" } }, { serialNumber: { contains: q, mode: "insensitive" } },
        { assignedTo: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] } },
      ],
    } : {}),
  };
}
