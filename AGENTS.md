# NexHR v2 — engineering conventions

NexHR is a multi-tenant HRMS (core HR, attendance, leave, payroll, recruitment, performance, assets, helpdesk …) for
Pakistani SMEs. Stack: **Next.js 16 App Router + React 19 + TypeScript + Tailwind 4 + Prisma 5 / PostgreSQL**.
Auth is our own signed-cookie session (`lib/session.ts`). No UI library — use the kit in `components/ui`.

## Next.js 16 rules (differs from older versions)
- `params` and `searchParams` are **Promises**: `export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> })` then `await` them.
- `cookies()` / `headers()` are async. Middleware is now `proxy.ts` (already written).
- A `"use server"` file may export **only async functions** (no constants, types are fine). Put client components in separate `"use client"` files.
- Server components by default. Only add `"use client"` for real interactivity. Never import `lib/db`, `lib/session`, `lib/permissions` into a client component.
- Docs are in `node_modules/next/dist/docs/` if unsure.

## Commands
- Typecheck (the only verification you should run for compile errors): `npx tsc --noEmit` — other modules are being built in parallel, so ignore errors outside your own files.
- **Do not run** `next build`, `next dev`, `prisma db push`, `prisma migrate`, `npm install` (ask in your report if a package is truly needed).
- A dev server may be running at http://localhost:3000 and PostgreSQL at `localhost:54329` with demo data. Smoke-test pages with curl:
  `curl -s -c jar.txt "http://localhost:3000/api/dev/login?email=hr@nexhr.demo"` then `curl -s -b jar.txt http://localhost:3000/leave -o out.html -w "%{http_code}"`.
  Demo users (password `Demo@1234`): `owner@nexhr.demo` (OWNER), `hr@nexhr.demo` (HR_ADMIN), `manager@nexhr.demo` (MANAGER with reports), `employee@nexhr.demo` (EMPLOYEE). If the server/data is not up yet, rely on tsc.
- One-off scripts against the DB: `npx tsx path/to/script.ts` (the `.env` already points at the local DB). Keep scratch scripts out of the repo (delete them).

## Hard rules
1. **`prisma/schema.prisma` is frozen.** Read it first — it is the contract between modules. If you really need a change, work around it and list the request in your final report.
2. **Stay in your own folders** (given in your task). Do not edit shared files: `lib/*.ts` (top level), `components/ui/*`, `components/shell/*`, `app/(app)/layout.tsx`, `app/layout.tsx`, `lib/nav.ts`, `proxy.ts`, `prisma/*`, `package.json`. If a shared helper is missing, add it inside your module folder and mention it in the report.
3. **Tenant isolation:** every query must be scoped by `companyId` from the session. Any id coming from the client (form field, URL) must be re-checked to belong to the company (`findFirst({ where: { id, companyId } })`). Never trust role/employee ids from the client.
4. **Authorisation:** guard every page and every action. `requireSession()` (any signed-in tenant user), `requireAdmin()` (page; OWNER/HR_ADMIN), `assertAdmin()` / `assertCanManage(employeeId)` (actions), `isAdmin(s)`, `isManager(s)`, `getTeamIds(s)`, `canView(s, employeeId)`, `myEmployeeId(s)`. Employees see only their own data; managers see their reporting line; admins see the company. An OWNER account may have `employeeId === null` — handle it (hide "my …" sections).
5. **Everything must really work**: no mock data, no "coming soon", no dead buttons, no TODOs. Every list needs an empty state. If something is out of scope, leave it out rather than faking it.
6. Notify and audit: call `notify*()` for anything a person must act on or learn about, and `audit()` for create/update/delete/approve by admins.
7. Money: plain `number` (Float), always `round2()` when computing; display with `money(n, s.company.currency)`.
8. ASCII punctuation only in source strings is not required, but do not use emoji in the UI.

## Dates (important — read `lib/dates.ts`)
- Date-only columns (`@db.Date`: joinDate, Attendance.date, leave start/end, Holiday.date …) are JS Dates at **UTC midnight**. Create them with `today(tz)`, `parseDate("YYYY-MM-DD")`, `dateOnly(y, m, d)`, `addDays`, `monthRange(year, month)`; read with `ymd(d)` (also the value for `<input type="date">`) and `fmtDate(d)`. Never use local getters (`getDate()`, `getMonth()`) on them — use `getUTC*`.
- Instants (checkIn, createdAt, scheduledAt) are shown with `fmtTime(d, tz)` / `fmtDateTime(d, tz)` and built from inputs with `zonedTime(day, "HH:mm", tz)` / `parseDateTimeLocal(value, tz)`. `tz = s.company.timezone`.
- Months are 1-12 everywhere (`monthName(m)`).

## Shared libraries (read the file before use)
| File | What |
|---|---|
| `lib/db.ts` | `db` Prisma client |
| `lib/session.ts` | `requireSession()`, `getSession()`, `Session` (`userId, name, email, role, companyId, employeeId, company{ name, slug, timezone, currency, … }`), `requirePlatform()` for the super-admin console |
| `lib/permissions.ts` | guards listed above |
| `lib/action.ts` | `act()`, `ActionResult`, `UserError`, FormData readers `str, optStr, reqStr, numOf, optNum, bool` |
| `lib/dates.ts`, `lib/format.ts` | dates; `money, num, fullName, humanize, cn, round2, toCsv, csvResponse, parseCsv, slugify` |
| `lib/notify.ts` | `notifyUsers, notifyEmployees, notifyAdmins, notifyApprovers, audit, sendMail, appUrl` |
| `lib/files.ts` | `saveUpload(s, fd.get("file"), { ownerEmployeeId })` → file id; `fileUrl(id)` → `/api/files/<id>`; `deleteFile` |
| `lib/calendar.ts` | `getDayMatrix(companyId, { from, to, employeeIds? })` → per-employee `DayInfo[]` (code P/L/HD/A/LV/UL/H/W/-), `summarize(days)`, `countWorkingDays()` — the single source of truth for attendance/leave/payroll day status |
| `lib/employees.ts` | `createEmployee()` (runs all new-hire automation), `setSalaryStructure()`, `defaultStructureLines()`, `applyChecklist()`, `exitEmployee()`, `generatePassword()` |
| `lib/leave-balances.ts` | `ensureLeaveBalances()`, `leaveYearOf()`, `availableOf()` |
| `lib/company-setup.ts` | `provisionCompany()` (new workspace + defaults) |
| `lib/automation/index.ts` | `AutomationJob`, `runJob()`; each module owns `lib/automation/jobs/<module>.ts` |

## UI kit
Server-safe: `import { Button, LinkButton, Input, Textarea, Select, Checkbox, Field, FormGrid, PageHeader, Card, Section, StatCard, Badge, StatusBadge, Table, THead, TBody, TR, TH, TD, EmptyState, Avatar, Person, Tabs, DL, Progress, FilterBar } from "@/components/ui"`.
Client: `import { Modal, ActionForm, ActionButton, AutoSubmitSelect, PrintButton, useToast, useCloseModal } from "@/components/ui/client"`.
Icons: `lucide-react`. Charts: `recharts` (client components only). Brand colours are Tailwind tokens: `brand-50…900`, `ink`, `muted`, `line`, `canvas`.
Read both files — the JSDoc shows usage. Keep the look consistent: `PageHeader` at the top, content in `Section`/`Card`, tables with `Table`, statuses with `StatusBadge`, URL-driven `Tabs` (`?tab=`), filters in a GET `FilterBar`. Pages must work on mobile (tables scroll horizontally, grids collapse).
`(app)` pages are already wrapped by the shell (sidebar, header, toasts, max-width container) — render only the page content.

## Canonical patterns

```ts
// app/(app)/thing/actions.ts
"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, reqStr, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";

export async function saveThing(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const name = reqStr(fd, "name", "Name");
    const id = String(fd.get("id") ?? "");
    if (id) {
      const existing = await db.thing.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Not found.");
      await db.thing.update({ where: { id }, data: { name } });
    } else await db.thing.create({ data: { companyId: s.companyId, name } });
    await audit(s, id ? "UPDATE" : "CREATE", "Thing", id || null, `Saved thing ${name}`);
    revalidatePath("/thing");
    return "Saved";
  });
}
export async function deleteThing(id: string): Promise<ActionResult> {
  return act(async () => { const s = await assertAdmin(); await db.thing.deleteMany({ where: { id, companyId: s.companyId } }); revalidatePath("/thing"); return "Deleted"; });
}
```
```tsx
// app/(app)/thing/page.tsx  (server component)
export const metadata = { title: "Things" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const rows = await db.thing.findMany({ where: { companyId: s.companyId }, orderBy: { createdAt: "desc" } });
  return (<>
    <PageHeader title="Things" description="…" actions={admin && (
      <Modal trigger={<Button>Add thing</Button>} title="Add thing">
        <ActionForm action={saveThing}><Field label="Name" required><Input name="name" required /></Field></ActionForm>
      </Modal>)} />
    <Section padded={false}>{rows.length === 0 ? <EmptyState title="No things yet" /> : <Table>…</Table>}</Section>
  </>);
}
// one-click actions:  <ActionButton action={deleteThing.bind(null, r.id)} confirm="Delete this?" variant="ghost">Delete</ActionButton>
```
- File uploads: `<ActionForm>` with `<Input type="file" name="file" />` works (multipart is automatic); read with `fd.get("file")` → `saveUpload`.
- CSV export: a route handler `app/(app)/thing/export/route.ts` that checks the session and returns `csvResponse("things.csv", toCsv(headers, rows))`; link to it with a plain `<a href download>` styled via `buttonClass("outline")`.
- Server actions passed to client components must be imported from a `"use server"` file (or bound with `.bind`). Dates/Decimals cross the server→client boundary fine as `Date`/`number`; do not pass Prisma `Bytes`.
- Pagination: `?page=`; 25 rows per page for big lists.

## Final report (when you finish)
Short list: routes/files built, anything from the spec you did **not** finish, schema-change requests, and anything other modules must know.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
