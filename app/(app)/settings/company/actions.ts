"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, numOf, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";
import { deleteFile, fileUrl, saveUpload } from "@/lib/files";

function validTimezone(tz: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}
const fileIdOf = (url: string | null) => url?.match(/^\/api\/files\/([^/?]+)$/)?.[1] ?? null;

export async function saveCompanyProfile(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const name = reqStr(fd, "name", "Company name");
    const timezone = reqStr(fd, "timezone", "Timezone");
    if (!validTimezone(timezone)) throw new UserError("Please choose a valid timezone.");
    const currency = reqStr(fd, "currency", "Currency").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new UserError("Currency must be a three-letter code such as PKR.");
    const email = str(fd, "email");
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new UserError("Please enter a valid e-mail address.");

    const current = await db.company.findUniqueOrThrow({ where: { id: s.companyId }, select: { logoUrl: true } });
    let logoUrl = current.logoUrl;
    const uploaded = await saveUpload(s, fd.get("logo"), { isPublic: true, accept: /^image\// });
    if (uploaded) logoUrl = fileUrl(uploaded);
    else if (bool(fd, "removeLogo")) logoUrl = null;
    if (logoUrl !== current.logoUrl) await deleteFile(fileIdOf(current.logoUrl), s.companyId);

    await db.company.update({
      where: { id: s.companyId },
      data: {
        name, logoUrl, timezone, currency, email: email || null, industry: optStr(fd, "industry"), size: optStr(fd, "size"), address: optStr(fd, "address"), city: optStr(fd, "city"),
        country: str(fd, "country") || "Pakistan", phone: optStr(fd, "phone"), website: optStr(fd, "website"), ntn: optStr(fd, "ntn"),
      },
    });
    await audit(s, "UPDATE", "Company", s.companyId, `Updated the company profile${uploaded ? " and logo" : ""}`);
    revalidatePath("/", "layout");
    return "Company profile saved";
  });
}

export async function saveOrgDefaults(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const int = (key: string, label: string, min: number, max: number) => {
      const n = numOf(fd, key, NaN);
      if (!Number.isInteger(n) || n < min || n > max) throw new UserError(`${label} must be a whole number between ${min} and ${max}.`);
      return n;
    };
    const employeeCodePrefix = str(fd, "employeeCodePrefix").slice(0, 12);
    const data = {
      employeeCodePrefix,
      employeeCodeNext: int("employeeCodeNext", "Next employee number", 1, 9_999_999),
      probationMonths: int("probationMonths", "Probation period", 0, 24),
      noticePeriodDays: int("noticePeriodDays", "Notice period", 0, 365),
      fiscalYearStartMonth: int("fiscalYearStartMonth", "Fiscal year start", 1, 12),
    };
    await db.companySettings.upsert({ where: { companyId: s.companyId }, update: data, create: { companyId: s.companyId, ...data } });
    await audit(s, "UPDATE", "CompanySettings", s.companyId, `Updated organisation defaults (codes ${employeeCodePrefix || "without prefix"} from ${data.employeeCodeNext}, probation ${data.probationMonths} months, notice ${data.noticePeriodDays} days)`);
    revalidatePath("/settings/company");
    return "Organisation defaults saved";
  });
}
