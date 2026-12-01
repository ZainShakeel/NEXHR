/**
 * Demo data: plans, a platform super admin and a fully populated demo company.
 * Run with `npm run db:seed` (or automatically on the first `npm run dev`).
 */
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { db } from "../lib/db";
import { provisionCompany } from "../lib/company-setup";
import { applyChecklist, createEmployee } from "../lib/employees";
import { addDays, addMonths, dateOnly, dow, eachDay, monthRange, today, ymd, zonedTime } from "../lib/dates";
import { countWorkingDays } from "../lib/calendar";
import { leaveYearOf } from "../lib/leave-balances";

const PASSWORD = "Demo@1234";
const TZ = "Asia/Karachi";

// Deterministic pseudo-random so every seed looks the same
let seedN = 20261201;
const rnd = () => { seedN = (seedN * 1664525 + 1013904223) % 4294967296; return seedN / 4294967296; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

async function main() {
  if (await db.company.findUnique({ where: { slug: "demo-technologies" } })) {
    console.log("Demo data already present — skipping seed. Use `npm run db:reset` for a fresh database.");
    return;
  }
  const now = today(TZ);
  console.log("Seeding plans and platform admin…");

  const plans = [
    { code: "starter", name: "Starter", description: "For small teams getting organised", priceMonthly: 4999, priceYearly: 49990, maxEmployees: 25, sortOrder: 1,
      features: ["Employee records & documents", "Attendance with geofencing", "Leave management", "Payroll with payslips", "Employee self-service"] },
    { code: "growth", name: "Growth", description: "For growing companies", priceMonthly: 12999, priceYearly: 129990, maxEmployees: 100, sortOrder: 2,
      features: ["Everything in Starter", "Recruitment & careers page", "Onboarding & offboarding checklists", "Loans, advances & expense claims", "Asset tracking", "Reports & CSV exports"] },
    { code: "business", name: "Business", description: "For established organisations", priceMonthly: 29999, priceYearly: 299990, maxEmployees: 300, sortOrder: 3,
      features: ["Everything in Growth", "Performance reviews & goals", "Helpdesk", "Letters & policy acknowledgements", "Automation & audit log", "Multiple branches & shifts"] },
    { code: "enterprise", name: "Enterprise", description: "For large workforces", priceMonthly: 79999, priceYearly: 799990, maxEmployees: 2000, sortOrder: 4,
      features: ["Everything in Business", "Up to 2,000 employees", "Priority support", "Dedicated onboarding assistance"] },
  ];
  for (const p of plans) await db.plan.upsert({ where: { code: p.code }, update: p, create: p });

  await db.user.upsert({
    where: { email: "admin@nexhr.app" }, update: {},
    create: { email: "admin@nexhr.app", name: "Platform Admin", role: "SUPER_ADMIN", passwordHash: await bcrypt.hash("Admin@1234", 10) },
  });

  console.log("Creating demo company…");
  const { company, owner } = await provisionCompany({
    name: "Demo Technologies", ownerName: "Ayesha Khan", ownerEmail: "owner@nexhr.demo", ownerPassword: PASSWORD,
    phone: "+92 42 3577 0000", city: "Lahore", industry: "Information Technology", size: "11-50", planCode: "business", status: "ACTIVE",
  });
  const cid = company.id;
  await db.company.update({ where: { id: cid }, data: { address: "Plot 24, Main Boulevard, Gulberg III", website: "https://demo-technologies.example", ntn: "1234567-8", trialEndsAt: null } });
  const businessPlan = await db.plan.findUniqueOrThrow({ where: { code: "business" } });
  await db.subscription.deleteMany({ where: { companyId: cid } });
  await db.subscription.create({ data: { companyId: cid, planId: businessPlan.id, amount: businessPlan.priceYearly, cycle: "YEARLY", startDate: addMonths(now, -4), endDate: addMonths(now, 8), status: "ACTIVE", reference: "INV-2026-0142", notes: "Annual subscription" } });

  // A second, trial tenant so the platform console has something to show
  await provisionCompany({ name: "Bright Retail", ownerName: "Usman Tariq", ownerEmail: "owner@brightretail.demo", ownerPassword: PASSWORD, city: "Karachi", industry: "Retail", size: "51-200", planCode: "growth", trialDays: 9 });

  // ── Organisation ──
  const head = await db.branch.findFirstOrThrow({ where: { companyId: cid } });
  await db.branch.update({ where: { id: head.id }, data: { name: "Lahore Head Office", address: "Plot 24, Main Boulevard, Gulberg III", city: "Lahore", latitude: 31.5204, longitude: 74.3587, radius: 250 } });
  const khi = await db.branch.create({ data: { companyId: cid, name: "Karachi Office", address: "Shahrah-e-Faisal, PECHS", city: "Karachi", latitude: 24.8607, longitude: 67.0011, radius: 250 } });
  await db.department.createMany({ data: ["Engineering", "Sales", "Marketing", "Customer Support"].map((name) => ({ companyId: cid, name })) });
  const dept = Object.fromEntries((await db.department.findMany({ where: { companyId: cid } })).map((d) => [d.name, d.id]));
  const titles = ["Chief Executive Officer", "HR Manager", "HR Executive", "Finance Manager", "Accountant", "Engineering Manager", "Senior Software Engineer", "Software Engineer", "QA Engineer", "UI/UX Designer",
    "Sales Manager", "Sales Executive", "Marketing Manager", "Content Specialist", "Support Lead", "Support Associate", "Operations Manager", "Office Administrator", "Software Engineering Intern"];
  await db.designation.createMany({ data: titles.map((title) => ({ companyId: cid, title })) });
  const desig = Object.fromEntries((await db.designation.findMany({ where: { companyId: cid } })).map((d) => [d.title, d.id]));
  const general = await db.shift.findFirstOrThrow({ where: { companyId: cid } });
  const evening = await db.shift.create({ data: { companyId: cid, name: "Support Evening (2 to 11)", startTime: "14:00", endTime: "23:00", breakMinutes: 60 } });

  const y = now.getUTCFullYear();
  await db.holiday.createMany({
    data: [
      [y, 2, 5, "Kashmir Day"], [y, 3, 21, "Eid-ul-Fitr"], [y, 3, 22, "Eid-ul-Fitr (2nd day)"], [y, 3, 23, "Pakistan Day"], [y, 5, 1, "Labour Day"],
      [y, 5, 27, "Eid-ul-Adha"], [y, 5, 28, "Eid-ul-Adha (2nd day)"], [y, 8, 14, "Independence Day"], [y, 11, 9, "Iqbal Day"], [y, 12, 25, "Quaid-e-Azam Day"],
      [y + 1, 2, 5, "Kashmir Day"], [y + 1, 3, 23, "Pakistan Day"], [y + 1, 5, 1, "Labour Day"],
    ].map(([yy, m, d, name]) => ({ companyId: cid, name: name as string, date: dateOnly(yy as number, m as number, d as number) })),
  });

  // ── People ──
  console.log("Creating employees…");
  type P = [first: string, last: string, gender: "Male" | "Female", title: string, department: string, basic: number, monthsAgo: number, email?: string, role?: "HR_ADMIN" | "MANAGER"];
  const ceo = await db.employee.create({
    data: {
      companyId: cid, userId: owner.id, code: "EMP-0001", firstName: "Ayesha", lastName: "Khan", email: owner.email, phone: "+92 300 1110001", gender: "Female",
      dateOfBirth: dateOnly(1982, 4, 12), cnic: "35202-1111111-2", city: "Lahore", joinDate: addMonths(now, -72), status: "ACTIVE", confirmationDate: addMonths(now, -69),
      departmentId: dept["Management"], designationId: desig["Chief Executive Officer"], branchId: head.id, shiftId: general.id, bankName: "HBL", accountTitle: "Ayesha Khan", accountNumber: "PK36HABB0000111122223333",
      taxApplicable: true, jobHistory: { create: { type: "JOINED", effectiveDate: addMonths(now, -72), toValue: "Founded the company" } },
    },
  });
  await db.companySettings.update({ where: { companyId: cid }, data: { employeeCodeNext: 2 } });

  const mk = async (p: P, managerId: string | null, extra: Partial<Parameters<typeof createEmployee>[1]> = {}) => {
    const [firstName, lastName, gender, title, department, basic, monthsAgo, email, role] = p;
    const joinDate = addDays(addMonths(now, -monthsAgo), -between(0, 20));
    const { employee } = await createEmployee(cid, {
      firstName, lastName, gender, email: email ?? `${firstName}.${lastName}@nexhr.demo`.toLowerCase(), joinDate, role, password: PASSWORD, silent: true,
      confirmed: monthsAgo > 3, phone: `+92 3${between(0, 4)}${between(0, 9)} ${between(1000000, 9999999)}`, dateOfBirth: dateOnly(between(1984, 2001), between(1, 12), between(1, 28)),
      cnic: `3520${between(1, 3)}-${between(1000000, 9999999)}-${between(1, 9)}`, maritalStatus: pick(["Single", "Married"]), bloodGroup: pick(["A+", "B+", "O+", "AB+", "O-"]),
      city: department === "Customer Support" ? "Karachi" : "Lahore", address: `House ${between(1, 300)}, Block ${pick(["A", "B", "C", "D"])}, ${pick(["DHA", "Johar Town", "Model Town", "Gulberg", "Bahria Town"])}`,
      departmentId: dept[department], designationId: desig[title], branchId: department === "Customer Support" ? khi.id : head.id,
      shiftId: department === "Customer Support" ? evening.id : general.id, managerId,
      employmentType: title.includes("Intern") ? "INTERN" : "FULL_TIME", basicSalary: basic,
      paymentMode: title.includes("Intern") ? "CASH" : "BANK", bankName: pick(["HBL", "Meezan Bank", "UBL", "Bank Alfalah", "MCB"]), accountTitle: `${firstName} ${lastName}`,
      accountNumber: `PK${between(10, 99)}MEZN00${between(10000000, 99999999)}${between(1000, 9999)}`, ...extra,
    });
    return employee;
  };

  await db.salaryStructure.create({ data: { employeeId: ceo.id, effectiveFrom: addMonths(now, -12), basic: 450000, gross: 742500, isCurrent: true, note: "Annual revision",
    lines: { create: (await db.salaryComponent.findMany({ where: { companyId: cid, defaultValue: { gt: 0 } } })).map((c) => ({ componentId: c.id, amount: (450000 * c.defaultValue) / 100 })) } } });

  const hr = await mk(["Sana", "Malik", "Female", "HR Manager", "Human Resources", 140000, 40, "hr@nexhr.demo", "HR_ADMIN"], ceo.id);
  const fin = await mk(["Imran", "Qureshi", "Male", "Finance Manager", "Finance", 160000, 44, undefined, "MANAGER"], ceo.id);
  const eng = await mk(["Bilal", "Ahmed", "Male", "Engineering Manager", "Engineering", 260000, 50, "manager@nexhr.demo", "MANAGER"], ceo.id);
  const sales = await mk(["Hamza", "Sheikh", "Male", "Sales Manager", "Sales", 170000, 30, undefined, "MANAGER"], ceo.id);
  const mkt = await mk(["Mahnoor", "Raza", "Female", "Marketing Manager", "Marketing", 150000, 26, undefined, "MANAGER"], ceo.id);
  const sup = await mk(["Farhan", "Siddiqui", "Male", "Support Lead", "Customer Support", 120000, 28, undefined, "MANAGER"], ceo.id);
  const ops = await mk(["Nadia", "Hussain", "Female", "Operations Manager", "Operations", 145000, 36, undefined, "MANAGER"], ceo.id);

  const demoEmp = await mk(["Ali", "Raza", "Male", "Software Engineer", "Engineering", 110000, 14, "employee@nexhr.demo"], eng.id);
  const team: [P, string][] = [
    [["Zara", "Iqbal", "Female", "HR Executive", "Human Resources", 70000, 16], hr.id],
    [["Kashif", "Mehmood", "Male", "Accountant", "Finance", 85000, 22], fin.id],
    [["Hassan", "Javed", "Male", "Senior Software Engineer", "Engineering", 210000, 38], eng.id],
    [["Fatima", "Noor", "Female", "Senior Software Engineer", "Engineering", 200000, 30], eng.id],
    [["Usman", "Ghani", "Male", "Software Engineer", "Engineering", 120000, 18], eng.id],
    [["Hira", "Aslam", "Female", "Software Engineer", "Engineering", 105000, 9], eng.id],
    [["Saad", "Farooq", "Male", "QA Engineer", "Engineering", 95000, 12], eng.id],
    [["Maryam", "Yousaf", "Female", "UI/UX Designer", "Engineering", 115000, 20], eng.id],
    [["Danish", "Akram", "Male", "Software Engineer", "Engineering", 90000, 2], eng.id],
    [["Rabia", "Zafar", "Female", "Software Engineering Intern", "Engineering", 35000, 1], eng.id],
    [["Adeel", "Butt", "Male", "Sales Executive", "Sales", 65000, 15], sales.id],
    [["Sidra", "Anwar", "Female", "Sales Executive", "Sales", 68000, 11], sales.id],
    [["Waqas", "Nawaz", "Male", "Sales Executive", "Sales", 60000, 5], sales.id],
    [["Amna", "Shahid", "Female", "Content Specialist", "Marketing", 75000, 13], mkt.id],
    [["Tariq", "Mirza", "Male", "Content Specialist", "Marketing", 72000, 7], mkt.id],
    [["Komal", "Rashid", "Female", "Support Associate", "Customer Support", 55000, 17], sup.id],
    [["Junaid", "Abbasi", "Male", "Support Associate", "Customer Support", 52000, 10], sup.id],
    [["Mehwish", "Saleem", "Female", "Support Associate", "Customer Support", 50000, 4], sup.id],
    [["Rizwan", "Haider", "Male", "Office Administrator", "Operations", 60000, 24], ops.id],
  ];
  const others = [];
  for (const [p, m] of team) others.push(await mk(p, m));
  const all = [ceo, hr, fin, eng, sales, mkt, sup, ops, demoEmp, ...others];
  const byName = (first: string) => all.find((e) => e.firstName === first)!;
  for (const [d, h] of [["Human Resources", hr], ["Finance", fin], ["Engineering", eng], ["Sales", sales], ["Marketing", mkt], ["Customer Support", sup], ["Operations", ops], ["Management", ceo]] as const) {
    await db.department.update({ where: { id: dept[d] }, data: { headId: h.id } });
  }
  await db.emergencyContact.createMany({ data: all.slice(0, 12).map((e) => ({ employeeId: e.id, name: `${pick(["Ahmed", "Khalid", "Rukhsana", "Shazia", "Naveed"])} ${e.lastName}`, relation: pick(["Father", "Mother", "Spouse", "Brother"]), phone: `+92 30${between(0, 9)} ${between(1000000, 9999999)}` })) });
  await db.education.createMany({ data: all.slice(0, 14).map((e) => ({ employeeId: e.id, degree: pick(["BS Computer Science", "BBA", "MBA", "BS Software Engineering", "B.Com"]), institute: pick(["LUMS", "FAST-NUCES", "University of the Punjab", "COMSATS", "IBA Karachi", "UET Lahore"]), year: between(2005, 2022) })) });
  // Onboarding checklists for the two newest joiners
  for (const e of [byName("Danish"), byName("Rabia")]) await applyChecklist(cid, e.id, "ONBOARDING", e.joinDate);
  const rabiaTasks = await db.employeeTask.findMany({ where: { employeeId: byName("Danish").id }, take: 5 });
  await db.employeeTask.updateMany({ where: { id: { in: rabiaTasks.map((t) => t.id) } }, data: { status: "DONE", completedAt: new Date(), completedByName: "Sana Malik" } });

  // ── Attendance: from 3 months back until yesterday ──
  console.log("Generating attendance…");
  const from = monthRange(addMonths(now, -3).getUTCFullYear(), addMonths(now, -3).getUTCMonth() + 1).start;
  const holidays = new Set((await db.holiday.findMany({ where: { companyId: cid } })).map((h) => ymd(h.date)));
  const att: Prisma.AttendanceCreateManyInput[] = [];
  const plannedLeave = new Map<string, Set<string>>(); // employeeId -> ymd set (filled below, before attendance)

  // ── Leave requests (past approved, pending, rejected) ──
  const lt = Object.fromEntries((await db.leaveType.findMany({ where: { companyId: cid } })).map((t) => [t.code, t]));
  const leaveYear = leaveYearOf(now, 1);
  const mkLeave = async (emp: { id: string; branchId: string | null }, code: string, start: Date, len: number, status: "APPROVED" | "PENDING" | "REJECTED", reason: string, half = false) => {
    let s = start;
    while ([0, 6].includes(dow(s)) || holidays.has(ymd(s))) s = addDays(s, 1);
    const e = half ? s : addDays(s, len - 1);
    const days = half ? 0.5 : await countWorkingDays(cid, s, e, emp.branchId);
    if (days <= 0) return;
    await db.leaveRequest.create({
      data: { companyId: cid, employeeId: emp.id, leaveTypeId: lt[code]!.id, startDate: s, endDate: e, days, isHalfDay: half, reason, status,
        ...(status !== "PENDING" ? { decidedByName: "Sana Malik", decidedAt: new Date(start.getTime() - 3 * 86400000), decisionNote: status === "REJECTED" ? "Critical release week — please pick other dates." : null } : {}),
        createdAt: new Date(Math.min(Date.now(), start.getTime() - 5 * 86400000)) },
    });
    if (status === "APPROVED") {
      if (leaveYearOf(s, 1) === leaveYear) await db.leaveBalance.updateMany({ where: { employeeId: emp.id, leaveTypeId: lt[code]!.id, year: leaveYear }, data: { used: { increment: days } } });
      if (!half) { const set = plannedLeave.get(emp.id) ?? new Set<string>(); eachDay(s, e).forEach((d) => set.add(ymd(d))); plannedLeave.set(emp.id, set); }
    }
  };
  const reasons = ["Family function out of city", "Not feeling well", "Personal work", "Travelling to hometown", "Medical appointment", "Child's school event"];
  for (const e of all.slice(1)) {
    if (rnd() < 0.75) await mkLeave(e, pick(["AL", "CL", "SL", "CL"]), addDays(now, -between(12, 80)), between(1, 3), "APPROVED", pick(reasons));
    if (rnd() < 0.3) await mkLeave(e, "SL", addDays(now, -between(5, 60)), 1, "APPROVED", "Fever", rnd() < 0.4);
  }
  await mkLeave(demoEmp, "AL", addDays(now, 9), 3, "PENDING", "Cousin's wedding in Islamabad");
  await mkLeave(byName("Hira"), "CL", addDays(now, 3), 1, "PENDING", "Personal work at the bank");
  await mkLeave(byName("Usman"), "AL", addDays(now, 14), 5, "PENDING", "Family trip to northern areas");
  await mkLeave(byName("Adeel"), "CL", addDays(now, 5), 2, "PENDING", "Moving to a new house");
  await mkLeave(byName("Komal"), "SL", addDays(now, 1), 1, "PENDING", "Dental procedure");
  await mkLeave(byName("Saad"), "AL", addDays(now, -20), 4, "REJECTED", "Short vacation");
  await mkLeave(byName("Kashif"), "UL", addDays(now, -33), 2, "APPROVED", "Extended personal leave");
  await mkLeave(byName("Fatima"), "AL", addDays(now, -1), 3, "APPROVED", "Family visit"); // on leave today

  for (const e of all) {
    const isEvening = e.shiftId !== general.id;
    const [sh, eh] = isEvening ? [14, 23] : [9, 18];
    const habit = rnd(); // some people are habitually late
    for (const d of eachDay(from > e.joinDate ? from : e.joinDate, addDays(now, -1))) {
      const key = ymd(d);
      if ([0, 6].includes(dow(d)) || holidays.has(key) || plannedLeave.get(e.id)?.has(key)) continue;
      const r = rnd();
      if (r < 0.025 && e.id !== ceo.id) continue; // absent
      const lateBy = rnd() < (habit > 0.85 ? 0.35 : 0.07) ? between(18, 75) : between(-20, 12);
      const half = rnd() < 0.015;
      const outBy = half ? -between(250, 300) : rnd() < 0.12 ? between(45, 150) : between(-5, 25);
      const start = zonedTime(d, `${String(sh).padStart(2, "0")}:00`, TZ), end = zonedTime(d, `${String(eh).padStart(2, "0")}:00`, TZ);
      const checkIn = new Date(start.getTime() + lateBy * 60000), checkOut = new Date(end.getTime() + outBy * 60000);
      const elapsed = Math.round((checkOut.getTime() - checkIn.getTime()) / 60000);
      const worked = elapsed > 300 ? elapsed - 60 : elapsed;
      const late = lateBy > 15 ? lateBy : 0;
      const ot = outBy >= 30 ? outBy : 0;
      att.push({ companyId: cid, employeeId: e.id, date: d, checkIn, checkOut, status: worked < 240 ? "HALF_DAY" : late ? "LATE" : "PRESENT", lateMinutes: late,
        earlyLeaveMinutes: outBy < 0 ? -outBy : 0, workedMinutes: worked, overtimeMinutes: ot, overtimeApproved: ot > 0 && rnd() < 0.7, source: "WEB", inGeofence: true,
        inLat: e.branchId === khi.id ? 24.8607 : 31.5204, inLng: e.branchId === khi.id ? 67.0011 : 74.3587 });
    }
  }
  // Today: most people already checked in (if today is a working day)
  if (![0, 6].includes(dow(now)) && !holidays.has(ymd(now))) {
    for (const e of all) {
      if (e.shiftId !== general.id || plannedLeave.get(e.id)?.has(ymd(now)) || e.id === demoEmp.id || rnd() < 0.15) continue;
      const lateBy = rnd() < 0.15 ? between(20, 50) : between(-15, 10);
      const checkIn = new Date(zonedTime(now, "09:00", TZ).getTime() + lateBy * 60000);
      if (checkIn.getTime() > Date.now()) continue;
      att.push({ companyId: cid, employeeId: e.id, date: now, checkIn, status: lateBy > 15 ? "LATE" : "PRESENT", lateMinutes: lateBy > 15 ? lateBy : 0, source: "WEB", inGeofence: true });
    }
  }
  for (let i = 0; i < att.length; i += 1000) await db.attendance.createMany({ data: att.slice(i, i + 1000), skipDuplicates: true });

  await db.attendanceRequest.createMany({ data: [
    { companyId: cid, employeeId: demoEmp.id, date: addDays(now, -2), type: "MISSED_PUNCH", requestedIn: zonedTime(addDays(now, -2), "09:05", TZ), requestedOut: zonedTime(addDays(now, -2), "18:10", TZ), reason: "Forgot to check out — was in a client call until late." },
    { companyId: cid, employeeId: byName("Hira").id, date: addDays(now, -3), type: "WORK_FROM_HOME", reason: "Worked from home due to heavy rain and road closures." },
    { companyId: cid, employeeId: byName("Adeel").id, date: addDays(now, -6), type: "CORRECTION", requestedIn: zonedTime(addDays(now, -6), "09:00", TZ), requestedOut: zonedTime(addDays(now, -6), "18:00", TZ), reason: "Was at a client site in the morning, could not check in.", status: "APPROVED", decidedByName: "Hamza Sheikh", decidedAt: new Date() },
  ] });

  // ── Loans, adjustments, expenses (before payroll so the runs pick them up) ──
  const start2 = addMonths(now, -2), prev = addMonths(now, -1);
  await db.loan.createMany({ data: [
    { companyId: cid, employeeId: byName("Usman").id, type: "LOAN", amount: 240000, installments: 12, installmentAmount: 20000, startMonth: start2.getUTCMonth() + 1, startYear: start2.getUTCFullYear(), balance: 240000, reason: "Home renovation", status: "ACTIVE", decidedByName: "Sana Malik", decidedAt: addMonths(now, -3) },
    { companyId: cid, employeeId: byName("Komal").id, type: "ADVANCE", amount: 30000, installments: 2, installmentAmount: 15000, startMonth: prev.getUTCMonth() + 1, startYear: prev.getUTCFullYear(), balance: 30000, reason: "Medical emergency", status: "ACTIVE", decidedByName: "Sana Malik", decidedAt: addMonths(now, -1) },
    { companyId: cid, employeeId: demoEmp.id, type: "LOAN", amount: 150000, installments: 10, installmentAmount: 15000, startMonth: addMonths(now, 1).getUTCMonth() + 1, startYear: addMonths(now, 1).getUTCFullYear(), balance: 150000, reason: "Motorbike purchase", status: "PENDING" },
  ] });
  await db.payrollAdjustment.createMany({ data: [
    { companyId: cid, employeeId: byName("Hassan").id, month: prev.getUTCMonth() + 1, year: prev.getUTCFullYear(), type: "EARNING", name: "Project delivery bonus", amount: 50000, taxable: true, createdByName: "Sana Malik" },
    { companyId: cid, employeeId: byName("Adeel").id, month: prev.getUTCMonth() + 1, year: prev.getUTCFullYear(), type: "EARNING", name: "Sales commission", amount: 28000, taxable: true, createdByName: "Sana Malik" },
    { companyId: cid, employeeId: byName("Sidra").id, month: now.getUTCMonth() + 1, year: now.getUTCFullYear(), type: "EARNING", name: "Sales commission", amount: 22000, taxable: true, createdByName: "Sana Malik" },
  ] });
  const cat = Object.fromEntries((await db.expenseCategory.findMany({ where: { companyId: cid } })).map((c) => [c.name, c.id]));
  await db.expenseClaim.createMany({ data: [
    { companyId: cid, employeeId: byName("Adeel").id, categoryId: cat["Travel"]!, title: "Client visit — Faisalabad", amount: 8500, expenseDate: addDays(now, -40), status: "APPROVED", decidedByName: "Hamza Sheikh", decidedAt: addDays(now, -38) },
    { companyId: cid, employeeId: byName("Hamza").id, categoryId: cat["Client Entertainment"]!, title: "Dinner with Packages Ltd team", amount: 14200, expenseDate: addDays(now, -36), status: "APPROVED", decidedByName: "Sana Malik", decidedAt: addDays(now, -35) },
    { companyId: cid, employeeId: demoEmp.id, categoryId: cat["Training"]!, title: "AWS certification exam fee", amount: 42000, expenseDate: addDays(now, -4), description: "Solutions Architect Associate exam", status: "PENDING" },
    { companyId: cid, employeeId: byName("Sidra").id, categoryId: cat["Fuel"]!, title: "Fuel for client meetings (November)", amount: 6300, expenseDate: addDays(now, -3), status: "PENDING" },
    { companyId: cid, employeeId: byName("Rizwan").id, categoryId: cat["Office Supplies"]!, title: "Printer toner and stationery", amount: 11800, expenseDate: addDays(now, -9), status: "APPROVED", viaPayroll: false, decidedByName: "Nadia Hussain", decidedAt: addDays(now, -8) },
    { companyId: cid, employeeId: byName("Tariq").id, categoryId: cat["Meals"]!, title: "Team lunch", amount: 9500, expenseDate: addDays(now, -15), status: "REJECTED", decidedByName: "Mahnoor Raza", decidedAt: addDays(now, -14), decisionNote: "Not pre-approved." },
  ] });

  // ── Payroll: previous two months paid, last month approved (uses the payroll engine) ──
  try {
    const payroll = await import("../lib/payroll/engine");
    console.log("Running payroll for previous months…");
    for (const [offset, state] of [[-3, "PAID"], [-2, "PAID"], [-1, "APPROVED"]] as const) {
      const m = addMonths(dateOnly(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), offset);
      const run = await payroll.generatePayroll(cid, m.getUTCFullYear(), m.getUTCMonth() + 1, "Sana Malik");
      await payroll.approvePayroll(run.id, "Ayesha Khan");
      if (state === "PAID") await payroll.markPayrollPaid(run.id, "Sana Malik");
    }
    await db.notification.deleteMany({ where: { user: { companyId: cid }, title: { contains: "payslip" } } });
  } catch (e) {
    console.warn("Payroll runs were not seeded:", (e as Error).message);
  }

  // ── Assets ──
  const assetDefs: [string, string, number, string?][] = [
    ["MacBook Pro 14\" M3", "Laptop", 620000, "Bilal"], ["Dell Latitude 5440", "Laptop", 285000, "Ali"], ["Dell Latitude 5440", "Laptop", 285000, "Hassan"], ["Lenovo ThinkPad T14", "Laptop", 310000, "Fatima"],
    ["HP ProBook 450", "Laptop", 240000, "Usman"], ["HP ProBook 450", "Laptop", 240000, "Sana"], ["Lenovo ThinkPad E14", "Laptop", 215000], ["Dell 27\" Monitor", "Monitor", 78000, "Maryam"],
    ["Dell 24\" Monitor", "Monitor", 52000, "Ali"], ["iPhone 14", "Mobile Phone", 265000, "Hamza"], ["Samsung Galaxy A55", "Mobile Phone", 125000, "Adeel"], ["Jabra Evolve2 Headset", "Accessory", 38000, "Komal"],
    ["Toyota Corolla 2022 (LEB-4521)", "Vehicle", 6200000, "Ayesha"], ["HP LaserJet Pro M404", "Printer", 115000], ["Logitech Conference Cam", "Accessory", 92000], ["Dell Latitude 5420", "Laptop", 190000],
  ];
  let n = 1;
  for (const [name, category, cost, holder] of assetDefs) {
    const emp = holder ? byName(holder) : null;
    const tag = `AST-${String(n).padStart(4, "0")}`;
    const a = await db.asset.create({ data: { companyId: cid, name, tag, category, cost, serialNumber: `SN${between(100000, 999999)}${n}`, purchaseDate: addMonths(now, -between(4, 30)),
      status: emp ? "ASSIGNED" : n === 16 ? "IN_REPAIR" : "AVAILABLE", assignedToId: emp?.id ?? null, condition: n === 16 ? "Needs repair" : "Good" } });
    if (emp) await db.assetAssignment.create({ data: { assetId: a.id, employeeId: emp.id, assignedAt: addMonths(now, -between(1, 10)), note: "Issued by IT" } });
    n++;
  }

  // ── Recruitment ──
  const jobs = await Promise.all([
    db.jobOpening.create({ data: { companyId: cid, title: "Senior React Developer", departmentId: dept["Engineering"], designationId: desig["Senior Software Engineer"], branchId: head.id, openings: 2, workMode: "HYBRID",
      description: "We are looking for a Senior React Developer to build and scale our customer-facing web applications.\n\nYou will work closely with product and design, mentor junior engineers and own features end to end.",
      requirements: "- 4+ years of professional experience with React and TypeScript\n- Strong understanding of web performance and accessibility\n- Experience with Next.js and REST/GraphQL APIs\n- Good communication skills",
      salaryMin: 250000, salaryMax: 400000, showSalary: true, status: "OPEN", hiringManagerId: eng.id, publishedAt: addDays(now, -21), closingDate: addDays(now, 25) } }),
    db.jobOpening.create({ data: { companyId: cid, title: "Sales Executive", departmentId: dept["Sales"], designationId: desig["Sales Executive"], branchId: khi.id, openings: 1,
      description: "Join our Karachi sales team to grow our SME customer base. You will manage the full sales cycle from prospecting to closing.",
      requirements: "- 1-3 years of B2B sales experience\n- Excellent spoken Urdu and English\n- Own conveyance preferred", status: "OPEN", hiringManagerId: sales.id, publishedAt: addDays(now, -10), closingDate: addDays(now, 20) } }),
    db.jobOpening.create({ data: { companyId: cid, title: "Finance Intern", departmentId: dept["Finance"], branchId: head.id, employmentType: "INTERN", openings: 1,
      description: "A six-month internship for fresh commerce graduates to learn accounts payable, payroll support and reporting.", status: "DRAFT", hiringManagerId: fin.id } }),
  ]);
  const cands: [number, string, string, "APPLIED" | "SCREENING" | "INTERVIEW" | "OFFER" | "REJECTED", number | null, number, string][] = [
    [0, "Ahsan Riaz", "LINKEDIN", "INTERVIEW", 4, 350000, "Arbisoft"], [0, "Nimra Tahir", "CAREERS_PAGE", "SCREENING", 3, 300000, "Systems Ltd"], [0, "Shahzaib Ali", "REFERRAL", "OFFER", 5, 380000, "10Pearls"],
    [0, "Mariam Lodhi", "CAREERS_PAGE", "APPLIED", null, 280000, "Netsol"], [0, "Faisal Karim", "CAREERS_PAGE", "REJECTED", 2, 420000, "Freelance"], [0, "Iqra Bashir", "LINKEDIN", "APPLIED", null, 320000, "Devsinc"],
    [1, "Owais Memon", "CAREERS_PAGE", "INTERVIEW", 4, 80000, "Jazz"], [1, "Sadia Parveen", "AGENCY", "SCREENING", 3, 70000, "Daraz"], [1, "Taimoor Shah", "CAREERS_PAGE", "APPLIED", null, 65000, "Foodpanda"],
  ];
  for (const [j, name, source, stage, rating, expected, currentCompany] of cands) {
    const c = await db.candidate.create({ data: { companyId: cid, jobId: jobs[j]!.id, name, email: `${name.toLowerCase().replace(/ /g, ".")}@example.com`, phone: `+92 3${between(10, 49)} ${between(1000000, 9999999)}`,
      source, stage, rating, expectedSalary: expected, currentSalary: Math.round(expected * 0.8), currentCompany, noticePeriodDays: pick([15, 30, 30, 60]),
      coverLetter: "I am excited about this opportunity and believe my experience is a strong match for the role.",
      ...(stage === "OFFER" ? { offeredSalary: 360000, offerDate: addDays(now, -2), joiningDate: addDays(now, 28) } : {}), ...(stage === "REJECTED" ? { rejectionReason: "Salary expectations above budget" } : {}),
      createdAt: new Date(Date.now() - between(2, 20) * 86400000),
      activities: { create: [{ text: `Applied via ${source.replace(/_/g, " ").toLowerCase()}`, byName: "System" }, ...(stage !== "APPLIED" ? [{ text: `Moved to ${stage.toLowerCase()}`, byName: "Sana Malik" }] : [])] } } });
    if (stage === "INTERVIEW") await db.interview.create({ data: { candidateId: c.id, title: "Technical interview", scheduledAt: zonedTime(addDays(now, between(1, 4)), "11:00", TZ), mode: "VIDEO", location: "Google Meet", interviewerId: j === 0 ? eng.id : sales.id } });
    if (stage === "OFFER") await db.interview.create({ data: { candidateId: c.id, title: "Final interview", scheduledAt: zonedTime(addDays(now, -6), "15:00", TZ), mode: "ONSITE", location: "Lahore Head Office", interviewerId: eng.id, status: "COMPLETED", rating: 5, feedback: "Excellent system design skills and a great culture fit." } });
  }

  // ── Performance ──
  const goalDefs: [string, string, number, string][] = [
    ["Ali", "Ship the customer portal v2", 60, "IN_PROGRESS"], ["Ali", "Complete AWS Solutions Architect certification", 30, "IN_PROGRESS"], ["Ali", "Reduce API error rate below 0.5%", 100, "COMPLETED"],
    ["Hassan", "Lead migration to the new design system", 75, "IN_PROGRESS"], ["Fatima", "Mentor two junior engineers", 50, "IN_PROGRESS"], ["Adeel", "Close PKR 12M in new business", 65, "IN_PROGRESS"],
    ["Amna", "Publish 24 blog articles", 40, "IN_PROGRESS"], ["Komal", "Maintain CSAT above 92%", 80, "IN_PROGRESS"], ["Bilal", "Hire two senior engineers", 20, "IN_PROGRESS"], ["Usman", "Improve test coverage to 80%", 0, "NOT_STARTED"],
  ];
  await db.goal.createMany({ data: goalDefs.map(([who, title, progress, status]) => ({ companyId: cid, employeeId: byName(who).id, title, progress, status, dueDate: addDays(now, between(20, 90)), createdByName: "Bilal Ahmed" })) });
  const cycle = await db.reviewCycle.create({ data: { companyId: cid, name: `Annual Review ${y}`, periodStart: dateOnly(y, 1, 1), periodEnd: dateOnly(y, 12, 31), dueDate: addDays(now, 20), status: "ACTIVE" } });
  const comp = (self?: number, manager?: number) => ["Quality of work", "Productivity", "Communication", "Teamwork", "Initiative", "Reliability"].map((name) => ({ name, self: self ? Math.min(5, self + (rnd() < 0.3 ? 1 : 0)) : null, manager: manager ? Math.max(1, manager - (rnd() < 0.3 ? 1 : 0)) : null }));
  for (const e of all.filter((x) => x.id !== ceo.id && x.joinDate < addMonths(now, -3))) {
    const r = rnd();
    const status = e.id === demoEmp.id ? "PENDING_SELF" : r < 0.35 ? "COMPLETED" : r < 0.7 ? "PENDING_MANAGER" : "PENDING_SELF";
    const self = between(3, 5), mgr = between(3, 5);
    await db.review.create({ data: { companyId: cid, cycleId: cycle.id, employeeId: e.id, reviewerId: e.managerId, status,
      ...(status !== "PENDING_SELF" ? { selfRating: self, selfComments: "A productive year with solid delivery on my key goals.", achievements: "Delivered all assigned projects on time and supported the team during peak periods.", submittedAt: new Date(), competencies: comp(self) } : {}),
      ...(status === "COMPLETED" ? { managerRating: mgr, managerComments: "Consistent performer who takes ownership.", improvementAreas: "Could delegate more and document decisions.", finalRating: mgr, completedAt: new Date(), competencies: comp(self, mgr) } : {}) } });
  }

  // ── Communication, documents, helpdesk ──
  await db.announcement.createMany({ data: [
    { companyId: cid, title: "Annual performance reviews are open", body: `The ${y} annual review cycle is now live.\n\nPlease complete your self-assessment under Performance → My reviews before the due date. Managers will complete their reviews in the following week.`, pinned: true, authorName: "Sana Malik", publishAt: new Date(Date.now() - 2 * 86400000) },
    { companyId: cid, title: "Office closed on 25 December", body: "The office will remain closed on Quaid-e-Azam Day. The support team will follow the holiday roster shared by Farhan.", authorName: "Sana Malik", publishAt: new Date(Date.now() - 5 * 86400000) },
    { companyId: cid, title: "Welcome Danish and Rabia!", body: "Please join us in welcoming Danish Akram and Rabia Zafar to the Engineering team. Say hello when you see them around!", authorName: "Bilal Ahmed", departmentId: dept["Engineering"], publishAt: new Date(Date.now() - 9 * 86400000) },
  ] });
  const policies = await Promise.all([
    db.policyDocument.create({ data: { companyId: cid, title: "Code of Conduct", category: "Policy", description: "Expected standards of professional behaviour.", requiresAck: true,
      body: "1. Treat colleagues, customers and partners with respect.\n2. Avoid conflicts of interest and disclose them when they arise.\n3. Protect confidential company and customer information.\n4. Harassment or discrimination of any kind is not tolerated.\n5. Report concerns to HR without fear of retaliation." } }),
    db.policyDocument.create({ data: { companyId: cid, title: "Leave & Attendance Policy", category: "Policy", description: "Working hours, late arrivals and leave entitlements.", requiresAck: true,
      body: "Working hours are 9:00 AM to 6:00 PM, Monday to Friday, with a 15-minute grace period.\n\nThree late arrivals in a month result in a one-day salary deduction.\n\nAnnual leave: 14 days, Casual leave: 10 days, Sick leave: 8 days per year. Annual leave should be requested at least 3 days in advance." } }),
    db.policyDocument.create({ data: { companyId: cid, title: "Remote Work Guidelines", category: "Handbook", description: "How hybrid and remote work is arranged.", body: "Hybrid employees may work remotely up to two days a week with their manager's approval. Remote check-in is available from the attendance page." } }),
  ]);
  await db.policyAck.createMany({ data: all.slice(0, 15).filter((e) => e.id !== demoEmp.id).map((e) => ({ policyId: policies[0]!.id, employeeId: e.id })) });
  const tpl = await db.letterTemplate.findFirstOrThrow({ where: { companyId: cid, name: "Employment Verification" } });
  await db.letter.create({ data: { companyId: cid, employeeId: demoEmp.id, templateId: tpl.id, title: "Employment Verification", issuedByName: "Sana Malik",
    body: `${now.toISOString().slice(0, 10)}\n\nTO WHOM IT MAY CONCERN\n\nThis is to confirm that Ali Raza is employed with Demo Technologies as Software Engineer on a full-time basis.\n\nThis letter is issued on the request of the employee without any liability on the part of the company.\n\n\nHuman Resources\nDemo Technologies` } });

  const tickets: [string, string, string, string, string, string, string | null][] = [
    ["Ali", "IT", "VPN not connecting from home", "The VPN client shows 'authentication failed' since yesterday evening.", "HIGH", "IN_PROGRESS", "Rizwan"],
    ["Komal", "PAYROLL", "Advance deduction query", "Please confirm how many instalments are left for my salary advance.", "MEDIUM", "OPEN", null],
    ["Amna", "HR", "Update my marital status", "I recently got married and need my records and insurance updated.", "LOW", "RESOLVED", "Zara"],
    ["Usman", "ADMIN", "Parking sticker request", "I need a parking sticker for my new car.", "LOW", "OPEN", null],
  ];
  let tn = 1;
  for (const [who, category, subject, description, priority, status, assignee] of tickets) {
    await db.ticket.create({ data: { companyId: cid, number: tn++, employeeId: byName(who).id, category, subject, description, priority, status, assigneeId: assignee ? byName(assignee).id : null,
      resolvedAt: status === "RESOLVED" ? new Date() : null, createdAt: new Date(Date.now() - between(1, 6) * 86400000),
      comments: status !== "OPEN" ? { create: [{ body: "Thanks for reporting — we are looking into it.", byName: assignee ? `${byName(assignee).firstName} ${byName(assignee).lastName}` : "HR" }] } : undefined } });
  }

  // ── A pending resignation ──
  await db.separation.create({ data: { companyId: cid, employeeId: byName("Waqas").id, type: "RESIGNATION", noticeDate: addDays(now, -2), lastWorkingDay: addDays(now, 28), reason: "Relocating to Islamabad for family reasons." } });

  // ── Notifications & audit trail for the demo accounts ──
  const users = await db.user.findMany({ where: { companyId: cid, email: { in: ["owner@nexhr.demo", "hr@nexhr.demo", "manager@nexhr.demo", "employee@nexhr.demo"] } } });
  const uid = (email: string) => users.find((u) => u.email === email)!.id;
  await db.notification.createMany({ data: [
    { userId: uid("hr@nexhr.demo"), title: "5 leave requests are waiting for approval", link: "/leave?tab=team", type: "ACTION" },
    { userId: uid("hr@nexhr.demo"), title: "Waqas Nawaz submitted a resignation", body: "Proposed last working day in 28 days", link: "/offboarding?tab=separations", type: "ACTION" },
    { userId: uid("hr@nexhr.demo"), title: "Ali Raza requested a loan of PKR 150,000", link: "/loans?tab=requests", type: "ACTION" },
    { userId: uid("owner@nexhr.demo"), title: "Last month's payroll is approved and ready to be paid", link: "/payroll?tab=runs", type: "ACTION" },
    { userId: uid("manager@nexhr.demo"), title: "Ali Raza applied for Annual Leave (3 days)", link: "/leave?tab=team", type: "ACTION" },
    { userId: uid("manager@nexhr.demo"), title: "Interview scheduled with Ahsan Riaz", body: "Senior React Developer — technical interview", link: "/recruitment?tab=interviews" },
    { userId: uid("employee@nexhr.demo"), title: "Your self-assessment is due", body: `Annual Review ${y}`, link: "/performance?tab=reviews", type: "ACTION" },
    { userId: uid("employee@nexhr.demo"), title: "Please acknowledge: Code of Conduct", link: "/documents", type: "ACTION" },
  ] });
  await db.auditLog.createMany({ data: [
    { companyId: cid, userId: uid("hr@nexhr.demo"), userName: "Sana Malik", action: "CREATE", entity: "Employee", summary: "Added employee Rabia Zafar (Software Engineering Intern)", createdAt: new Date(Date.now() - 26 * 86400000) },
    { companyId: cid, userId: uid("hr@nexhr.demo"), userName: "Sana Malik", action: "APPROVE", entity: "Loan", summary: "Approved advance of PKR 30,000 for Komal Rashid", createdAt: new Date(Date.now() - 20 * 86400000) },
    { companyId: cid, userId: uid("owner@nexhr.demo"), userName: "Ayesha Khan", action: "APPROVE", entity: "PayrollRun", summary: "Approved last month's payroll", createdAt: new Date(Date.now() - 2 * 86400000) },
    { companyId: cid, userId: uid("hr@nexhr.demo"), userName: "Sana Malik", action: "CREATE", entity: "Announcement", summary: "Published announcement: Annual performance reviews are open", createdAt: new Date(Date.now() - 2 * 86400000) },
  ] });

  console.log(`\nSeed complete: ${all.length} employees, ${att.length} attendance rows.`);
  console.log("  Company admin : owner@nexhr.demo / Demo@1234");
  console.log("  HR admin      : hr@nexhr.demo / Demo@1234");
  console.log("  Manager       : manager@nexhr.demo / Demo@1234");
  console.log("  Employee      : employee@nexhr.demo / Demo@1234");
  console.log("  Platform admin: admin@nexhr.app / Admin@1234");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
