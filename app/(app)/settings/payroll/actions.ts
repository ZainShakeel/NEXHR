"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, numOf, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";
import { round2 } from "@/lib/format";
import { RESERVED_CODES, validateSlabs, type TaxSlabLike } from "@/lib/payroll/calc";

const PATH = "/settings/payroll";
const FY = /^\d{4}(-\d{2})?$/;

// ───────────── Salary components ─────────────

export async function saveComponent(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const name = reqStr(fd, "name", "Name");
    const code = reqStr(fd, "code", "Code").toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,11}$/.test(code)) throw new UserError("Code must be 2-12 letters, digits or underscores and start with a letter (e.g. HRA).");
    if (RESERVED_CODES.includes(code)) throw new UserError(`"${code}" is reserved by the payroll engine. Please choose another code.`);
    const type = str(fd, "type") === "DEDUCTION" ? ("DEDUCTION" as const) : ("EARNING" as const);
    const calcType = str(fd, "calcType") === "PERCENT_OF_BASIC" ? "PERCENT_OF_BASIC" : "FIXED";
    const defaultValue = round2(numOf(fd, "defaultValue"));
    if (defaultValue < 0) throw new UserError("Default value cannot be negative.");
    if (calcType === "PERCENT_OF_BASIC" && defaultValue > 500) throw new UserError("A percentage of basic above 500% looks wrong. Please check the default value.");
    const sortOrder = Math.round(numOf(fd, "sortOrder"));
    const data = { name, code, type, calcType, defaultValue, taxable: type === "EARNING" ? bool(fd, "taxable") : false, isActive: bool(fd, "isActive"), sortOrder };

    const id = str(fd, "id");
    const clash = await db.salaryComponent.findFirst({ where: { companyId: s.companyId, code, ...(id ? { id: { not: id } } : {}) } });
    if (clash) throw new UserError(`The code ${code} is already used by "${clash.name}".`);
    if (id) {
      const existing = await db.salaryComponent.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { lines: true } } } });
      if (!existing) throw new UserError("Component not found.");
      if (existing._count.lines > 0 && (existing.type !== type || existing.code !== code)) {
        throw new UserError("This component is used in salary structures, so its type and code cannot be changed. Create a new component instead.");
      }
      await db.salaryComponent.update({ where: { id }, data });
    } else await db.salaryComponent.create({ data: { ...data, companyId: s.companyId } });
    await audit(s, id ? "UPDATE" : "CREATE", "SalaryComponent", id || null, `${id ? "Updated" : "Added"} salary component ${name} (${code})`);
    revalidatePath(PATH);
    revalidatePath("/payroll");
    return "Component saved";
  });
}

export async function deleteComponent(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const existing = await db.salaryComponent.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { lines: true } } } });
    if (!existing) throw new UserError("Component not found.");
    if (existing._count.lines > 0) throw new UserError(`${existing.name} is used in ${existing._count.lines} salary structure line${existing._count.lines === 1 ? "" : "s"} and cannot be deleted. Deactivate it instead.`);
    await db.salaryComponent.delete({ where: { id } });
    await audit(s, "DELETE", "SalaryComponent", id, `Deleted salary component ${existing.name} (${existing.code})`);
    revalidatePath(PATH);
    return "Component deleted";
  });
}

export async function toggleComponent(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const existing = await db.salaryComponent.findFirst({ where: { id, companyId: s.companyId } });
    if (!existing) throw new UserError("Component not found.");
    await db.salaryComponent.update({ where: { id }, data: { isActive: !existing.isActive } });
    await audit(s, "UPDATE", "SalaryComponent", id, `${existing.isActive ? "Deactivated" : "Activated"} salary component ${existing.name}`);
    revalidatePath(PATH);
    return existing.isActive ? "Component deactivated. Existing salary structures keep it." : "Component activated";
  });
}

// ───────────── Tax slabs ─────────────

export async function saveTaxSlabs(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const fiscalYear = reqStr(fd, "fiscalYear", "Fiscal year");
    if (!FY.test(fiscalYear)) throw new UserError("Fiscal year must look like 2025-26 (or 2026 for a calendar fiscal year).");
    const mins = fd.getAll("min").map(String), maxs = fd.getAll("max").map(String), fixed = fd.getAll("fixed").map(String), rates = fd.getAll("rate").map(String);
    const parse = (v: string | undefined, label: string, row: number) => {
      const n = Number((v ?? "").replace(/,/g, "").trim() || "0");
      if (!Number.isFinite(n)) throw new UserError(`Slab ${row}: ${label} must be a number.`);
      return n;
    };
    const rows: TaxSlabLike[] = mins.map((m, i) => ({
      minIncome: parse(m, "From", i + 1),
      maxIncome: (maxs[i] ?? "").trim() === "" ? null : parse(maxs[i], "To", i + 1),
      fixedTax: round2(parse(fixed[i], "fixed tax", i + 1)),
      ratePercent: parse(rates[i], "rate", i + 1),
    }));
    const error = validateSlabs(rows);
    if (error) throw new UserError(error);
    rows.sort((a, b) => a.minIncome - b.minIncome);
    await db.$transaction([
      db.taxSlab.deleteMany({ where: { companyId: s.companyId, fiscalYear } }),
      db.taxSlab.createMany({ data: rows.map((r) => ({ ...r, companyId: s.companyId, fiscalYear })) }),
    ]);
    await audit(s, "UPDATE", "TaxSlab", null, `Updated income-tax slabs for fiscal year ${fiscalYear} (${rows.length} slabs)`);
    revalidatePath(PATH);
    return `Tax slabs saved for ${fiscalYear}. Recalculate any draft payroll to apply them.`;
  });
}

export async function copyTaxSlabs(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const from = reqStr(fd, "from", "Source fiscal year"), to = reqStr(fd, "to", "Fiscal year");
    if (!FY.test(to)) throw new UserError("Fiscal year must look like 2025-26.");
    if (from === to) throw new UserError("Choose a different fiscal year to copy from.");
    const source = await db.taxSlab.findMany({ where: { companyId: s.companyId, fiscalYear: from }, orderBy: { minIncome: "asc" } });
    if (source.length === 0) throw new UserError(`No slabs are saved for ${from}.`);
    await db.$transaction([
      db.taxSlab.deleteMany({ where: { companyId: s.companyId, fiscalYear: to } }),
      db.taxSlab.createMany({ data: source.map((r) => ({ companyId: s.companyId, fiscalYear: to, minIncome: r.minIncome, maxIncome: r.maxIncome, fixedTax: r.fixedTax, ratePercent: r.ratePercent })) }),
    ]);
    await audit(s, "UPDATE", "TaxSlab", null, `Copied income-tax slabs from ${from} to ${to}`);
    revalidatePath(PATH);
    return `Copied ${source.length} slabs from ${from} to ${to}`;
  });
}

// ───────────── Policy ─────────────

export async function savePayrollPolicy(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const int = (k: string, label: string, min: number, max: number) => {
      const n = numOf(fd, k, NaN);
      if (!Number.isInteger(n) || n < min || n > max) throw new UserError(`${label} must be a whole number between ${min} and ${max}.`);
      return n;
    };
    const amount = (k: string, label: string, max: number) => {
      const n = numOf(fd, k, 0);
      if (n < 0 || n > max) throw new UserError(`${label} must be between 0 and ${max.toLocaleString("en-US")}.`);
      return n;
    };
    const perDayBasis = str(fd, "perDayBasis");
    if (!["CALENDAR", "WORKING", "FIXED_30"].includes(perDayBasis)) throw new UserError("Please choose how the per-day salary is calculated.");
    const overtimeMultiplier = numOf(fd, "overtimeMultiplier", 1.5);
    if (!(overtimeMultiplier > 0) || overtimeMultiplier > 10) throw new UserError("Overtime multiplier must be between 0.1 and 10.");
    const data = {
      payDay: int("payDay", "Pay day", 1, 31),
      perDayBasis,
      lateDeductionEnabled: bool(fd, "lateDeductionEnabled"),
      latesPerDeductionDay: int("latesPerDeductionDay", "Lates per deducted day", 1, 31),
      absentDeductionEnabled: bool(fd, "absentDeductionEnabled"),
      overtimeEnabled: bool(fd, "overtimeEnabled"),
      overtimeMultiplier,
      taxEnabled: bool(fd, "taxEnabled"),
      eobiEnabled: bool(fd, "eobiEnabled"),
      eobiEmployeeAmount: round2(amount("eobiEmployeeAmount", "EOBI employee amount", 1_000_000)),
      eobiEmployerAmount: round2(amount("eobiEmployerAmount", "EOBI employer amount", 1_000_000)),
      pfEnabled: bool(fd, "pfEnabled"),
      pfEmployeePercent: amount("pfEmployeePercent", "Provident fund employee %", 100),
      pfEmployerPercent: amount("pfEmployerPercent", "Provident fund employer %", 100),
      fiscalYearStartMonth: int("fiscalYearStartMonth", "Fiscal year start month", 1, 12),
      autoPayrollDraft: bool(fd, "autoPayrollDraft"),
      autoPayrollDay: int("autoPayrollDay", "Automatic draft day", 1, 31),
    };
    await db.companySettings.upsert({ where: { companyId: s.companyId }, update: data, create: { companyId: s.companyId, ...data } });
    await audit(s, "UPDATE", "CompanySettings", null, "Updated payroll policy");
    revalidatePath(PATH);
    revalidatePath("/payroll");
    return "Payroll policy saved. It applies the next time payroll is generated or recalculated.";
  });
}
