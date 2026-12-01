import { db } from "@/lib/db";
import { addDays, dayOf, diffDays, fmtDate, zonedTime } from "@/lib/dates";
import { fullName, humanize, money, num, round2 } from "@/lib/format";
import { avg, pct, sum, type ReportCtx, type ReportResult } from "./types";

const STAGES = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED"] as const;

export async function recruitmentReport(c: ReportCtx): Promise<ReportResult> {
  // Managers only see the openings they (or their reporting line) are hiring for.
  const managerScope = c.scopeIds ? [...c.scopeIds, ...(c.s.employeeId ? [c.s.employeeId] : [])] : null;
  const start = zonedTime(c.from, "00:00", c.tz), end = zonedTime(addDays(c.to, 1), "00:00", c.tz);
  const candidates = await db.candidate.findMany({
    where: {
      companyId: c.companyId, createdAt: { gte: start, lt: end },
      job: { companyId: c.companyId, ...(c.departmentId ? { departmentId: c.departmentId } : {}), ...(c.branchId ? { branchId: c.branchId } : {}), ...(managerScope ? { hiringManagerId: { in: managerScope } } : {}) },
    },
    select: { stage: true, source: true, createdAt: true, updatedAt: true, offerDate: true, job: { select: { id: true, title: true, status: true, openings: true, department: { select: { name: true } } } } },
  });
  const daysToHire = (x: (typeof candidates)[number]) => Math.max(0, diffDays(x.offerDate ?? dayOf(x.updatedAt, c.tz), dayOf(x.createdAt, c.tz)));
  const hired = candidates.filter((x) => x.stage === "HIRED");
  const count = (list: typeof candidates, stage: string) => list.filter((x) => x.stage === stage).length;
  const jobs = [...new Map(candidates.map((x) => [x.job.id, x.job])).values()];
  const jobRows = jobs.map((j) => {
    const list = candidates.filter((x) => x.job.id === j.id);
    const h = list.filter((x) => x.stage === "HIRED");
    return {
      job: j.title, department: j.department?.name ?? "—", status: humanize(j.status), openings: j.openings, total: list.length,
      applied: count(list, "APPLIED"), screening: count(list, "SCREENING"), interview: count(list, "INTERVIEW"), offer: count(list, "OFFER"), hired: h.length, rejected: count(list, "REJECTED"),
      days: h.length ? Math.round(avg(h.map(daysToHire))) : null,
    };
  }).sort((a, b) => b.total - a.total);
  const sources = [...new Set(candidates.map((x) => x.source))].map((s) => {
    const list = candidates.filter((x) => x.source === s);
    return { source: humanize(s), candidates: list.length, hired: count(list, "HIRED"), conversion: pct(count(list, "HIRED"), list.length) };
  }).sort((a, b) => b.candidates - a.candidates);
  return {
    stats: [
      { label: "Candidates", value: num(candidates.length), hint: `${jobs.length} job opening${jobs.length === 1 ? "" : "s"}` },
      { label: "In progress", value: num(candidates.length - hired.length - count(candidates, "REJECTED")) },
      { label: "Offers out", value: num(count(candidates, "OFFER")) },
      { label: "Hired", value: num(hired.length), hint: `${num(pct(hired.length, candidates.length), 1)}% conversion` },
      { label: "Average time to hire", value: hired.length ? `${Math.round(avg(hired.map(daysToHire)))} days` : "—" },
    ],
    charts: [{ type: "bar", title: "Candidates by current stage", data: STAGES.map((s) => ({ name: humanize(s), candidates: count(candidates, s) })), xKey: "name", series: [{ key: "candidates", label: "Candidates" }] }],
    tables: [
      {
        key: "jobs", title: "Funnel by job opening", description: "Candidates who applied in the period, by their current stage.", empty: "No candidates applied in this period.",
        columns: [
          { key: "job", label: "Job opening" }, { key: "department", label: "Department" }, { key: "status", label: "Job status" }, { key: "openings", label: "Openings", fmt: "num" }, { key: "total", label: "Candidates", fmt: "num" },
          { key: "applied", label: "Applied", fmt: "num" }, { key: "screening", label: "Screening", fmt: "num" }, { key: "interview", label: "Interview", fmt: "num" }, { key: "offer", label: "Offer", fmt: "num" },
          { key: "hired", label: "Hired", fmt: "num" }, { key: "rejected", label: "Rejected", fmt: "num" }, { key: "days", label: "Days to hire", fmt: "num" },
        ],
        rows: jobRows,
        totals: jobRows.length ? { job: "Total", total: candidates.length, applied: count(candidates, "APPLIED"), screening: count(candidates, "SCREENING"), interview: count(candidates, "INTERVIEW"), offer: count(candidates, "OFFER"), hired: hired.length, rejected: count(candidates, "REJECTED") } : undefined,
      },
      {
        key: "sources", title: "By source", empty: "No candidates applied in this period.",
        columns: [{ key: "source", label: "Source" }, { key: "candidates", label: "Candidates", fmt: "num" }, { key: "hired", label: "Hired", fmt: "num" }, { key: "conversion", label: "Conversion", fmt: "pct" }],
        rows: sources,
      },
    ],
  };
}

export async function assetsReport(c: ReportCtx): Promise<ReportResult> {
  const assets = await db.asset.findMany({
    where: { companyId: c.companyId },
    include: { assignedTo: { select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } } } },
    orderBy: [{ category: "asc" }, { tag: "asc" }],
  });
  const value = (list: typeof assets) => round2(sum(list, (a) => a.cost ?? 0));
  const st = (list: typeof assets, s: string) => list.filter((a) => a.status === s).length;
  const cats = [...new Set(assets.map((a) => a.category))].map((category) => {
    const list = assets.filter((a) => a.category === category);
    return { category, total: list.length, assigned: st(list, "ASSIGNED"), available: st(list, "AVAILABLE"), repair: st(list, "IN_REPAIR"), retired: st(list, "RETIRED"), value: value(list) };
  }).sort((a, b) => b.total - a.total);
  const statuses = [...new Set(["AVAILABLE", "ASSIGNED", "IN_REPAIR", "RETIRED", ...assets.map((a) => a.status)])].map((s) => ({ status: humanize(s), count: st(assets, s), share: pct(st(assets, s), assets.length), value: value(assets.filter((a) => a.status === s)) })).filter((r) => r.count > 0);
  const holders = [...new Map(assets.filter((a) => a.assignedTo).map((a) => [a.assignedTo!.id, a.assignedTo!])).values()].map((e) => {
    const list = assets.filter((a) => a.assignedToId === e.id);
    return { _href: `/people/${e.id}`, employee: fullName(e), code: e.code, department: e.department?.name ?? "—", count: list.length, value: value(list), items: list.map((a) => `${a.name} (${a.tag})`).join(", ") };
  }).sort((a, b) => b.count - a.count || a.employee.localeCompare(b.employee));
  return {
    stats: [
      { label: "Assets", value: num(assets.length), hint: `${cats.length} categor${cats.length === 1 ? "y" : "ies"}` },
      { label: "Assigned", value: num(st(assets, "ASSIGNED")), hint: `${num(pct(st(assets, "ASSIGNED"), assets.length), 1)}% utilisation` },
      { label: "Available", value: num(st(assets, "AVAILABLE")) },
      { label: "In repair", value: num(st(assets, "IN_REPAIR")) },
      { label: "Total value", value: money(value(assets), c.currency), hint: "Purchase cost" },
    ],
    charts: [
      { type: "stacked", title: "Assets by category", data: cats.map((x) => ({ name: x.category, assigned: x.assigned, available: x.available, other: x.repair + x.retired })), xKey: "name", series: [{ key: "assigned", label: "Assigned" }, { key: "available", label: "Available" }, { key: "other", label: "In repair / retired", color: "#f59e0b" }] },
      { type: "donut", title: "Assets by status", data: statuses.map((x) => ({ name: x.status, count: x.count })), xKey: "name", series: [{ key: "count", label: "Assets" }] },
    ],
    tables: [
      {
        key: "categories", title: "By category", empty: "No assets have been registered yet.",
        columns: [{ key: "category", label: "Category" }, { key: "total", label: "Total", fmt: "num" }, { key: "assigned", label: "Assigned", fmt: "num" }, { key: "available", label: "Available", fmt: "num" }, { key: "repair", label: "In repair", fmt: "num" }, { key: "retired", label: "Retired", fmt: "num" }, { key: "value", label: "Value", fmt: "money" }],
        rows: cats,
        totals: cats.length ? { category: "Total", total: assets.length, assigned: st(assets, "ASSIGNED"), available: st(assets, "AVAILABLE"), repair: st(assets, "IN_REPAIR"), retired: st(assets, "RETIRED"), value: value(assets) } : undefined,
      },
      {
        key: "statuses", title: "By status", empty: "No assets have been registered yet.",
        columns: [{ key: "status", label: "Status" }, { key: "count", label: "Assets", fmt: "num" }, { key: "share", label: "Share", fmt: "pct" }, { key: "value", label: "Value", fmt: "money" }],
        rows: statuses,
      },
      {
        key: "assignees", title: "By assignee", empty: "No assets are assigned to anyone.",
        columns: [{ key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "count", label: "Assets", fmt: "num" }, { key: "value", label: "Value", fmt: "money" }, { key: "items", label: "Items" }],
        rows: holders,
      },
      {
        key: "register", title: "Asset register", empty: "No assets have been registered yet.",
        columns: [{ key: "tag", label: "Tag" }, { key: "name", label: "Asset" }, { key: "category", label: "Category" }, { key: "serial", label: "Serial no." }, { key: "status", label: "Status" }, { key: "condition", label: "Condition" }, { key: "assignee", label: "Assigned to" }, { key: "purchased", label: "Purchased" }, { key: "cost", label: "Cost", fmt: "money" }],
        rows: assets.map((a) => ({ tag: a.tag, name: a.name, category: a.category, serial: a.serialNumber ?? "", status: humanize(a.status), condition: a.condition ?? "", assignee: a.assignedTo ? fullName(a.assignedTo) : "", purchased: a.purchaseDate ? fmtDate(a.purchaseDate) : "", cost: a.cost }),
        ),
        totals: assets.length ? { tag: "Total", cost: value(assets) } : undefined,
      },
    ],
  };
}
