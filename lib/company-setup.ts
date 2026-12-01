/** Provisions a brand-new company workspace with sensible Pakistani defaults. Used by sign-up, the platform console and the seed. */
import bcrypt from "bcryptjs";
import { db } from "./db";
import { slugify } from "./format";
import { UserError } from "./action";

/** Salaried income-tax slabs (Pakistan, Finance Act 2025). Editable per company in Settings → Payroll. */
export const PK_TAX_SLABS = [
  { minIncome: 0, maxIncome: 600_000, fixedTax: 0, ratePercent: 0 },
  { minIncome: 600_000, maxIncome: 1_200_000, fixedTax: 0, ratePercent: 1 },
  { minIncome: 1_200_000, maxIncome: 2_200_000, fixedTax: 6_000, ratePercent: 11 },
  { minIncome: 2_200_000, maxIncome: 3_200_000, fixedTax: 116_000, ratePercent: 23 },
  { minIncome: 3_200_000, maxIncome: 4_100_000, fixedTax: 346_000, ratePercent: 30 },
  { minIncome: 4_100_000, maxIncome: null, fixedTax: 616_000, ratePercent: 35 },
];

export async function uniqueSlug(name: string) {
  const base = slugify(name) || "company";
  let slug = base, i = 1;
  while (await db.company.findUnique({ where: { slug } })) slug = `${base}-${++i}`;
  return slug;
}

export async function provisionCompany(input: {
  name: string; ownerName: string; ownerEmail: string; ownerPassword: string;
  phone?: string | null; city?: string | null; industry?: string | null; size?: string | null; planCode?: string; trialDays?: number; status?: "TRIAL" | "ACTIVE";
}) {
  const email = input.ownerEmail.toLowerCase().trim();
  if (await db.user.findUnique({ where: { email } })) throw new UserError("An account with this e-mail already exists.");
  const plan = await db.plan.findFirst({ where: input.planCode ? { code: input.planCode } : { isActive: true }, orderBy: { sortOrder: "asc" } });
  const slug = await uniqueSlug(input.name);
  const trialDays = input.trialDays ?? 14;

  const company = await db.company.create({
    data: {
      name: input.name.trim(), slug, phone: input.phone ?? null, city: input.city ?? null, industry: input.industry ?? null, size: input.size ?? null,
      email, status: input.status ?? "TRIAL", trialEndsAt: new Date(Date.now() + trialDays * 86_400_000), planId: plan?.id ?? null,
      settings: { create: {} },
    },
  });
  const cid = company.id;
  const owner = await db.user.create({ data: { email, name: input.ownerName.trim(), passwordHash: await bcrypt.hash(input.ownerPassword, 10), role: "OWNER", companyId: cid } });

  await db.branch.create({ data: { companyId: cid, name: "Head Office", city: input.city ?? null, isHeadOffice: true } });
  await db.shift.create({ data: { companyId: cid, name: "General (9 to 6)", startTime: "09:00", endTime: "18:00", breakMinutes: 60, isDefault: true } });
  await db.department.createMany({ data: ["Management", "Human Resources", "Finance", "Operations"].map((name) => ({ companyId: cid, name })) });

  await db.leaveType.createMany({
    data: [
      { name: "Annual Leave", code: "AL", color: "#07845A", daysPerYear: 14, carryForward: true, maxCarryForward: 7, encashable: true, minNoticeDays: 3, availableAfterMonths: 3 },
      { name: "Casual Leave", code: "CL", color: "#0EA5E9", daysPerYear: 10 },
      { name: "Sick Leave", code: "SL", color: "#F59E0B", daysPerYear: 8 },
      { name: "Maternity Leave", code: "ML", color: "#DB2777", daysPerYear: 90, applicableGender: "FEMALE", allowHalfDay: false },
      { name: "Paternity Leave", code: "PL", color: "#7C3AED", daysPerYear: 7, applicableGender: "MALE", allowHalfDay: false },
      { name: "Unpaid Leave", code: "UL", color: "#64748B", daysPerYear: 0, isPaid: false },
    ].map((t) => ({ ...t, companyId: cid })),
  });
  await db.salaryComponent.createMany({
    data: [
      { name: "House Rent Allowance", code: "HRA", type: "EARNING" as const, calcType: "PERCENT_OF_BASIC", defaultValue: 45, taxable: true, sortOrder: 1 },
      { name: "Medical Allowance", code: "MED", type: "EARNING" as const, calcType: "PERCENT_OF_BASIC", defaultValue: 10, taxable: false, sortOrder: 2 },
      { name: "Utilities Allowance", code: "UTL", type: "EARNING" as const, calcType: "PERCENT_OF_BASIC", defaultValue: 10, taxable: true, sortOrder: 3 },
      { name: "Conveyance Allowance", code: "CNV", type: "EARNING" as const, calcType: "FIXED", defaultValue: 0, taxable: true, sortOrder: 4 },
      { name: "Mobile Allowance", code: "MOB", type: "EARNING" as const, calcType: "FIXED", defaultValue: 0, taxable: true, sortOrder: 5 },
      { name: "Health Insurance Contribution", code: "INS", type: "DEDUCTION" as const, calcType: "FIXED", defaultValue: 0, taxable: false, sortOrder: 20 },
    ].map((c) => ({ ...c, companyId: cid })),
  });
  for (const fiscalYear of ["2025-26", "2026-27"]) {
    await db.taxSlab.createMany({ data: PK_TAX_SLABS.map((s) => ({ ...s, companyId: cid, fiscalYear })) });
  }
  await db.expenseCategory.createMany({ data: ["Travel", "Meals", "Fuel", "Office Supplies", "Client Entertainment", "Training", "Other"].map((name) => ({ companyId: cid, name })) });

  await db.checklistTemplate.create({
    data: {
      companyId: cid, name: "Standard onboarding", type: "ONBOARDING", isDefault: true,
      items: { create: [
        { title: "Collect CNIC, degrees and experience letters", assigneeRole: "HR", dueInDays: 1, sortOrder: 1 },
        { title: "Sign employment contract", assigneeRole: "HR", dueInDays: 1, sortOrder: 2 },
        { title: "Complete personal profile and bank details", assigneeRole: "EMPLOYEE", dueInDays: 2, sortOrder: 3 },
        { title: "Issue laptop and access cards", assigneeRole: "HR", dueInDays: 1, sortOrder: 4 },
        { title: "Create e-mail and system accounts", assigneeRole: "HR", dueInDays: 1, sortOrder: 5 },
        { title: "Team introduction and first-week plan", assigneeRole: "MANAGER", dueInDays: 3, sortOrder: 6 },
        { title: "Read and acknowledge company policies", assigneeRole: "EMPLOYEE", dueInDays: 7, sortOrder: 7 },
        { title: "30-day check-in meeting", assigneeRole: "MANAGER", dueInDays: 30, sortOrder: 8 },
      ] },
    },
  });
  await db.checklistTemplate.create({
    data: {
      companyId: cid, name: "Standard offboarding", type: "OFFBOARDING", isDefault: true,
      items: { create: [
        { title: "Knowledge transfer and handover document", assigneeRole: "EMPLOYEE", dueInDays: 5, sortOrder: 1 },
        { title: "Reassign responsibilities and open work", assigneeRole: "MANAGER", dueInDays: 3, sortOrder: 2 },
        { title: "Return laptop, ID card and other assets", assigneeRole: "EMPLOYEE", dueInDays: 0, sortOrder: 3 },
        { title: "Revoke e-mail and system access", assigneeRole: "HR", dueInDays: 0, sortOrder: 4 },
        { title: "Conduct exit interview", assigneeRole: "HR", dueInDays: 1, sortOrder: 5 },
        { title: "Process final settlement", assigneeRole: "HR", dueInDays: 0, sortOrder: 6 },
        { title: "Issue experience letter", assigneeRole: "HR", dueInDays: 0, sortOrder: 7 },
      ] },
    },
  });
  await db.letterTemplate.createMany({
    data: [
      { name: "Experience Letter", body: "{{today}}\n\nTO WHOM IT MAY CONCERN\n\nThis is to certify that {{employee.name}} (Employee ID {{employee.code}}) worked with {{company.name}} as {{employee.designation}} in the {{employee.department}} department from {{employee.joinDate}} to {{employee.exitDate}}.\n\nDuring this period we found {{employee.firstName}} to be hardworking, dedicated and professional. We wish them every success in their future endeavours.\n\n\nHuman Resources\n{{company.name}}" },
      { name: "Employment Verification", body: "{{today}}\n\nTO WHOM IT MAY CONCERN\n\nThis is to confirm that {{employee.name}}, CNIC {{employee.cnic}}, is employed with {{company.name}} as {{employee.designation}} since {{employee.joinDate}} on a {{employee.employmentType}} basis. Their current monthly gross salary is {{employee.grossSalary}}.\n\nThis letter is issued on the request of the employee without any liability on the part of the company.\n\n\nHuman Resources\n{{company.name}}" },
      { name: "Confirmation Letter", body: "{{today}}\n\nDear {{employee.firstName}},\n\nWe are pleased to inform you that you have successfully completed your probation period. Your employment with {{company.name}} as {{employee.designation}} is confirmed with effect from {{employee.confirmationDate}}.\n\nWe appreciate your contribution and look forward to your continued success.\n\n\nHuman Resources\n{{company.name}}" },
      { name: "Warning Letter", body: "{{today}}\n\nDear {{employee.firstName}},\n\nThis letter serves as a formal warning regarding: ______________________.\n\nYou are advised to improve immediately. Failure to do so may lead to further disciplinary action in line with company policy.\n\n\nHuman Resources\n{{company.name}}" },
    ].map((t) => ({ ...t, companyId: cid })),
  });
  if (plan) {
    await db.subscription.create({ data: { companyId: cid, planId: plan.id, amount: 0, cycle: "TRIAL", startDate: new Date(), endDate: company.trialEndsAt!, status: "ACTIVE", notes: `${trialDays}-day free trial` } });
  }
  return { company, owner };
}
