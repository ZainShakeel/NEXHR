/**
 * Pure payroll arithmetic — no database, no session. Safe to import from client components (tax calculator)
 * and from scripts. The DB-facing engine lives in ./engine.ts and re-exports these.
 */
import { round2 } from "../format";

export interface TaxSlabLike { minIncome: number; maxIncome: number | null; fixedTax: number; ratePercent: number }

/** Reserved payslip line codes (salary component codes must not use these). */
export const LINE = {
  BASIC: "BASIC", OVERTIME: "OVERTIME", ADJ: "ADJ", ADJ_NT: "ADJ_NT", EXPENSE: "EXPENSE",
  PRORATA: "PRORATA", ABSENT: "ABSENT", UNPAID_LEAVE: "UNPAID_LEAVE", LATE: "LATE",
  ADJ_DED: "ADJ_DED", LOAN_PREFIX: "LOAN:", EOBI: "EOBI", PF: "PF", TAX: "TAX",
} as const;
export const RESERVED_CODES: string[] = ["BASIC", "OVERTIME", "ADJ", "ADJ_NT", "EXPENSE", "PRORATA", "ABSENT", "UNPAID_LEAVE", "LATE", "ADJ_DED", "LOAN", "EOBI", "PF", "TAX"];
const ATTENDANCE_CODES = new Set<string>([LINE.PRORATA, LINE.ABSENT, LINE.UNPAID_LEAVE, LINE.LATE]);
const ONE_OFF_EARNING_CODES = new Set<string>([LINE.OVERTIME, LINE.ADJ, LINE.ADJ_NT, LINE.EXPENSE]);

/**
 * Annual income tax for an annual taxable income using slab rows
 * (tax = fixedTax + ratePercent% of the amount above the slab's minIncome).
 */
export function calcAnnualTax(annualTaxableIncome: number, slabs: TaxSlabLike[]): number {
  if (!(annualTaxableIncome > 0) || slabs.length === 0) return 0;
  let slab: TaxSlabLike | null = null;
  for (const s of [...slabs].sort((a, b) => a.minIncome - b.minIncome)) if (annualTaxableIncome > s.minIncome) slab = s;
  if (!slab) return 0;
  return round2(slab.fixedTax + ((annualTaxableIncome - slab.minIncome) * slab.ratePercent) / 100);
}

export interface PayLine { type: "EARNING" | "DEDUCTION"; code: string; name: string; amount: number; sortOrder: number }

/**
 * Taxable income represented by a set of payslip lines. Works on stored lines, so earlier payslips of the
 * fiscal year can be re-derived: taxable recurring earnings (BASIC + taxable components) + overtime + taxable
 * adjustments, minus the taxable share of the attendance / proration deductions.
 */
export function taxableOfLines(lines: Pick<PayLine, "type" | "code" | "amount">[], taxableComponentCodes: Set<string>): number {
  let recurringAll = 0, recurringTaxable = 0, oneOffTaxable = 0, attendance = 0;
  for (const l of lines) {
    if (l.type === "EARNING") {
      if (l.code === LINE.OVERTIME || l.code === LINE.ADJ) oneOffTaxable += l.amount;
      else if (!ONE_OFF_EARNING_CODES.has(l.code)) {
        recurringAll += l.amount;
        if (l.code === LINE.BASIC || taxableComponentCodes.has(l.code)) recurringTaxable += l.amount;
      }
    } else if (ATTENDANCE_CODES.has(l.code)) attendance += l.amount;
  }
  const share = recurringAll > 0 ? recurringTaxable / recurringAll : 0;
  return round2(Math.max(0, recurringTaxable + oneOffTaxable - attendance * share));
}

/** Stable column / grouping label for a payslip line (names of attendance lines carry day counts). */
export function lineLabel(l: { code: string; name: string }): string {
  switch (l.code) {
    case LINE.BASIC: return "Basic salary";
    case LINE.OVERTIME: return "Overtime";
    case LINE.PRORATA: return "Not employed";
    case LINE.ABSENT: return "Absent days";
    case LINE.UNPAID_LEAVE: return "Unpaid leave";
    case LINE.LATE: return "Late arrivals";
    default: return l.name;
  }
}

export interface PayPolicy {
  perDayBasis: string;
  lateDeductionEnabled: boolean; latesPerDeductionDay: number; absentDeductionEnabled: boolean;
  overtimeEnabled: boolean; overtimeMultiplier: number; workingHoursPerDay: number;
  taxEnabled: boolean;
  eobiEnabled: boolean; eobiEmployeeAmount: number; eobiEmployerAmount: number;
  pfEnabled: boolean; pfEmployeePercent: number; pfEmployerPercent: number;
}

export interface PayslipInput {
  daysInMonth: number;
  policy: PayPolicy;
  employee: { taxApplicable: boolean; eobiApplicable: boolean; pfApplicable: boolean };
  structure: { basic: number; lines: { code: string; name: string; type: "EARNING" | "DEDUCTION"; amount: number; taxable: boolean; sortOrder: number }[] };
  attendance: {
    /** Calendar days of the month on which the employee was not employed (before joining / after exit) */
    notEmployedDays: number;
    /** Working days of the month on which the employee was not employed */
    notEmployedWorkingDays: number;
    /** Working days of the month while employed */
    workingDays: number;
    /** Full-day equivalents worked (future working days of an unfinished month count as present) */
    present: number;
    absent: number; paidLeave: number; unpaidLeave: number; lateCount: number; approvedOvertimeMinutes: number;
  };
  adjustments: { id: string; type: "EARNING" | "DEDUCTION"; name: string; amount: number; taxable: boolean }[];
  expenses: { id: string; title: string; amount: number }[];
  /** `balance` = outstanding balance still available for deduction */
  loans: { id: string; type: string; installmentAmount: number; balance: number }[];
  /** null = no income tax for this employee */
  tax: {
    slabs: TaxSlabLike[];
    /** Taxable income / tax of this employee's earlier payslips in the same fiscal year */
    priorTaxable: number; priorTax: number;
    /** Months of the fiscal year after this one in which the employee is expected to be paid */
    monthsRemainingAfter: number;
  } | null;
}

export interface PayslipResult {
  lines: PayLine[];
  basic: number; grossSalary: number; totalEarnings: number; totalDeductions: number; netPay: number;
  daysInPeriod: number; workingDays: number; paidDays: number; presentDays: number; absentDays: number;
  paidLeaveDays: number; unpaidLeaveDays: number; lateCount: number; overtimeHours: number;
  incomeTax: number; eobiEmployer: number; pfEmployer: number;
  /** Taxable income of this payslip */
  taxableIncome: number;
  /** Divisor used for the per-day rate */
  divisor: number; perDayRate: number; unpaidDays: number;
  loanDeductions: { loanId: string; amount: number }[];
  adjustmentIds: string[]; expenseIds: string[];
  capped: boolean; note: string | null;
}

const dayText = (n: number) => `${round2(n)} ${n === 1 ? "day" : "days"}`;

/** Computes one employee's payslip for a month. Pure: all inputs are passed in. */
export function computePayslip(input: PayslipInput): PayslipResult {
  const { policy: p, structure, attendance: a } = input;
  type Work = PayLine & { cap: number };
  const lines: Work[] = [];
  const add = (type: PayLine["type"], code: string, name: string, amount: number, sortOrder: number, cap = 0) => {
    const amt = round2(amount);
    if (amt > 0) lines.push({ type, code, name, amount: amt, sortOrder, cap });
  };

  // ── Contracted pay ──
  const basic = round2(structure.basic);
  const earningLines = structure.lines.filter((l) => l.type === "EARNING" && l.amount > 0);
  const deductionLines = structure.lines.filter((l) => l.type === "DEDUCTION" && l.amount > 0);
  const gross = round2(basic + earningLines.reduce((s, l) => s + round2(l.amount), 0));

  const monthWorkingDays = a.workingDays + a.notEmployedWorkingDays;
  let divisor = p.perDayBasis === "WORKING" ? monthWorkingDays : p.perDayBasis === "FIXED_30" ? 30 : input.daysInMonth;
  if (!(divisor > 0)) divisor = input.daysInMonth;
  const perDay = gross / divisor;

  add("EARNING", LINE.BASIC, "Basic salary", basic, 0);
  earningLines.forEach((l, i) => add("EARNING", l.code, l.name, l.amount, 1 + Math.min(98, i)));

  // ── Overtime ──
  const overtimeHours = round2(a.approvedOvertimeMinutes / 60);
  if (p.overtimeEnabled && overtimeHours > 0 && p.workingHoursPerDay > 0) {
    const hourly = perDay / p.workingHoursPerDay;
    add("EARNING", LINE.OVERTIME, `Overtime (${overtimeHours} hrs)`, overtimeHours * hourly * p.overtimeMultiplier, 100);
  }

  // ── One-off earnings ──
  const adjustmentIds: string[] = [], expenseIds: string[] = [];
  input.adjustments.filter((x) => x.type === "EARNING").forEach((x, i) => {
    if (round2(x.amount) > 0) { add("EARNING", x.taxable ? LINE.ADJ : LINE.ADJ_NT, x.name, x.amount, 110 + Math.min(39, i)); adjustmentIds.push(x.id); }
  });
  const expenseTotal = round2(input.expenses.reduce((s, x) => s + round2(x.amount), 0));
  if (expenseTotal > 0) {
    add("EARNING", LINE.EXPENSE, input.expenses.length === 1 ? `Expense reimbursement (${input.expenses[0].title})` : `Expense reimbursement (${input.expenses.length} claims)`, expenseTotal, 150);
    input.expenses.forEach((x) => { if (round2(x.amount) > 0) expenseIds.push(x.id); });
  }

  // ── Attendance & proration (unpaid days × per-day rate) ──
  const notEmployed = p.perDayBasis === "WORKING" ? a.notEmployedWorkingDays : a.notEmployedDays;
  const absent = p.absentDeductionEnabled ? a.absent : 0;
  const lateDays = p.lateDeductionEnabled && p.latesPerDeductionDay > 0 ? Math.floor(a.lateCount / p.latesPerDeductionDay) : 0;
  const unpaidDays = notEmployed + a.unpaidLeave + absent + lateDays;
  if (notEmployed > 0) add("DEDUCTION", LINE.PRORATA, `Not employed (${dayText(notEmployed)})`, notEmployed * perDay, 200, 10);
  if (absent > 0) add("DEDUCTION", LINE.ABSENT, `Absent days (${round2(absent)})`, absent * perDay, 201, 9);
  if (a.unpaidLeave > 0) add("DEDUCTION", LINE.UNPAID_LEAVE, `Unpaid leave (${round2(a.unpaidLeave)})`, a.unpaidLeave * perDay, 202, 8);
  if (lateDays > 0) add("DEDUCTION", LINE.LATE, `Late arrivals (${a.lateCount} lates = ${dayText(lateDays)})`, lateDays * perDay, 203, 7);

  // ── Recurring & one-off deductions ──
  deductionLines.forEach((l, i) => add("DEDUCTION", l.code, l.name, l.amount, 210 + Math.min(39, i), 3));
  input.adjustments.filter((x) => x.type === "DEDUCTION").forEach((x, i) => {
    if (round2(x.amount) > 0) { add("DEDUCTION", LINE.ADJ_DED, x.name, x.amount, 250 + Math.min(49, i), 2); adjustmentIds.push(x.id); }
  });
  input.loans.forEach((l, i) => {
    const amt = round2(Math.min(l.installmentAmount, l.balance));
    if (amt > 0) add("DEDUCTION", `${LINE.LOAN_PREFIX}${l.id}`, l.type === "ADVANCE" ? "Advance recovery" : "Loan repayment", amt, 300 + Math.min(99, i), 1);
  });

  // ── Statutory ──
  let eobiEmployer = 0, pfEmployer = 0;
  if (p.eobiEnabled && input.employee.eobiApplicable) {
    add("DEDUCTION", LINE.EOBI, "EOBI (employee share)", p.eobiEmployeeAmount, 400, 5);
    eobiEmployer = round2(Math.max(0, p.eobiEmployerAmount));
  }
  if (p.pfEnabled && input.employee.pfApplicable) {
    add("DEDUCTION", LINE.PF, `Provident fund (${round2(p.pfEmployeePercent)}% of basic)`, (basic * p.pfEmployeePercent) / 100, 401, 4);
    pfEmployer = round2(Math.max(0, (basic * p.pfEmployerPercent) / 100));
  }

  // ── Income tax: annualised projection over the fiscal year ──
  const taxableCodes = new Set(structure.lines.filter((l) => l.type === "EARNING" && l.taxable).map((l) => l.code));
  const taxableIncome = taxableOfLines(lines, taxableCodes);
  if (p.taxEnabled && input.employee.taxApplicable && input.tax) {
    const t = input.tax;
    const remaining = Math.max(0, Math.floor(t.monthsRemainingAfter));
    const regularMonthly = basic + earningLines.filter((l) => l.taxable).reduce((s, l) => s + round2(l.amount), 0);
    const projected = t.priorTaxable + taxableIncome + regularMonthly * remaining;
    const annualTax = calcAnnualTax(projected, t.slabs);
    add("DEDUCTION", LINE.TAX, "Income tax", Math.max(0, (annualTax - t.priorTax) / (remaining + 1)), 500, 6);
  }

  // ── Never let net pay go below zero: trim deductions, least essential first ──
  const sum = (type: PayLine["type"]) => round2(lines.filter((l) => l.type === type).reduce((s, l) => s + l.amount, 0));
  const totalEarnings = sum("EARNING");
  let excess = round2(sum("DEDUCTION") - totalEarnings);
  const capped = excess > 0;
  if (capped) {
    for (const l of lines.filter((x) => x.type === "DEDUCTION").sort((x, y) => x.cap - y.cap || y.sortOrder - x.sortOrder)) {
      if (excess <= 0) break;
      const cut = Math.min(l.amount, excess);
      l.amount = round2(l.amount - cut);
      excess = round2(excess - cut);
    }
  }
  const finalLines: PayLine[] = lines.filter((l) => l.amount > 0).sort((x, y) => x.sortOrder - y.sortOrder).map(({ cap: _cap, ...l }) => l);
  const totalDeductions = round2(finalLines.filter((l) => l.type === "DEDUCTION").reduce((s, l) => s + l.amount, 0));
  const loanDeductions = finalLines.filter((l) => l.code.startsWith(LINE.LOAN_PREFIX)).map((l) => ({ loanId: l.code.slice(LINE.LOAN_PREFIX.length), amount: l.amount }));

  return {
    lines: finalLines, basic, grossSalary: gross, totalEarnings, totalDeductions, netPay: round2(totalEarnings - totalDeductions),
    daysInPeriod: input.daysInMonth, workingDays: a.workingDays, paidDays: round2(Math.max(0, divisor - unpaidDays)),
    presentDays: round2(a.present), absentDays: round2(a.absent), paidLeaveDays: round2(a.paidLeave), unpaidLeaveDays: round2(a.unpaidLeave),
    lateCount: a.lateCount, overtimeHours,
    incomeTax: finalLines.find((l) => l.code === LINE.TAX)?.amount ?? 0, eobiEmployer, pfEmployer,
    taxableIncome, divisor, perDayRate: round2(perDay), unpaidDays: round2(unpaidDays),
    loanDeductions, adjustmentIds, expenseIds,
    capped, note: capped ? "Deductions were capped so that net pay is not negative." : null,
  };
}

/** Index (0-11) of a month inside the fiscal year that starts in `startMonth`. */
export const fiscalMonthIndex = (month: number, startMonth: number) => (month - startMonth + 12) % 12;
/** The (year, month) pairs of a fiscal year up to and including the given month. */
export function fiscalMonthsUpTo(year: number, month: number, startMonth: number): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = [];
  let y = month >= startMonth ? year : year - 1, m = startMonth;
  for (let i = 0; i < 12; i++) {
    out.push({ year: y, month: m });
    if (y === year && m === month) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Checks that slab rows start at 0, are contiguous and only the last one is open-ended. Returns a friendly error or null. */
export function validateSlabs(rows: TaxSlabLike[]): string | null {
  if (rows.length === 0) return "Add at least one slab.";
  const sorted = [...rows].sort((a, b) => a.minIncome - b.minIncome);
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i], n = i + 1;
    if ([r.minIncome, r.fixedTax, r.ratePercent].some((v) => !Number.isFinite(v) || v < 0)) return `Slab ${n}: amounts must be zero or more.`;
    if (r.ratePercent > 100) return `Slab ${n}: the rate cannot be more than 100%.`;
    if (i === 0 && r.minIncome !== 0) return "The first slab must start at 0.";
    const last = i === sorted.length - 1;
    if (last) {
      if (r.maxIncome != null) return "The last slab must have no upper limit (leave \"To\" empty).";
    } else {
      if (r.maxIncome == null) return `Slab ${n}: only the last slab can be open-ended. Enter its upper limit.`;
      if (!(r.maxIncome > r.minIncome)) return `Slab ${n}: the upper limit must be greater than the lower limit.`;
      if (r.maxIncome !== sorted[i + 1].minIncome) return `Slabs must be contiguous: slab ${n} ends at ${r.maxIncome.toLocaleString("en-US")} but slab ${n + 1} starts at ${sorted[i + 1].minIncome.toLocaleString("en-US")}.`;
    }
  }
  return null;
}
