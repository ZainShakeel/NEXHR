/** Public careers-site queries. Everything is derived from the URL slug — never from a session or form field. */
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { today } from "@/lib/dates";

/** The company behind a careers URL, or null when the slug is unknown or the workspace is suspended. */
export const getCareersCompany = cache(async (slug: string) => {
  if (!slug || slug.length > 80) return null;
  const c = await db.company.findUnique({
    where: { slug: slug.toLowerCase() },
    select: { id: true, name: true, slug: true, logoUrl: true, industry: true, city: true, country: true, website: true, timezone: true, currency: true, status: true },
  });
  if (!c || c.status === "SUSPENDED" || c.status === "CANCELLED") return null;
  return c;
});

/** Jobs visible to the public: OPEN and not past their closing date. */
export function publicJobWhere(companyId: string, timezone: string): Prisma.JobOpeningWhereInput {
  return { companyId, status: "OPEN", OR: [{ closingDate: null }, { closingDate: { gte: today(timezone) } }] };
}
