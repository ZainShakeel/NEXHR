# NexHR

A complete, multi-tenant HRMS for small and mid-sized companies: core HR, attendance, leave, payroll (Pakistan tax, EOBI, PF),
recruitment, onboarding/offboarding, performance, loans, expenses, assets, documents, helpdesk, reports and automation.

Built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 and Prisma on PostgreSQL.

## Run it locally

Requirements: Node.js 20+. No Docker and no database install needed — a local PostgreSQL is started for you.

```bash
npm install
npm run dev
```

The first run creates the database in `.data/`, applies the schema and loads demo data. Open http://localhost:3000.

| Role | E-mail | Password |
|---|---|---|
| Company owner | owner@nexhr.demo | Demo@1234 |
| HR admin | hr@nexhr.demo | Demo@1234 |
| Manager | manager@nexhr.demo | Demo@1234 |
| Employee | employee@nexhr.demo | Demo@1234 |
| Platform (super) admin | admin@nexhr.app | Admin@1234 |

Useful scripts: `npm run db:reset` (wipe and reseed), `npm run db:seed`, `npm run db:studio`, `npm run typecheck`, `npm run build`.

## Modules

| Area | What it does |
|---|---|
| People | Employee directory, profiles, documents, job history, org chart, CSV import/export, departments, designations, branches |
| Attendance | Web check-in/out with geofencing, shifts, holidays, late / half-day / overtime rules, corrections, daily log, monthly sheet |
| Leave | Leave types and policies, balances, accrual and carry-forward, approvals, team calendar |
| Payroll | Salary structures, one-click monthly payroll, income tax slabs, EOBI, PF, loan recovery, adjustments, payslips, bank sheet |
| Loans & expenses | Loan / advance requests with instalments, expense claims with receipts, reimbursement through payroll |
| Recruitment | Job openings, public careers page, candidate pipeline, interviews, offers, one-click hire |
| Onboarding / offboarding | Checklist templates, task tracking, resignations, final settlement |
| Performance | Goals, review cycles, self and manager assessments |
| Workplace | Assets, company documents and policy acknowledgements, letter generation, helpdesk tickets, announcements |
| Insights | Role-aware dashboard, reports with CSV export, audit log |
| Platform | Super-admin console for companies, plans and subscriptions; public marketing site and sign-up |

## Automation

Jobs live in `lib/automation/jobs/` (attendance closing, absence and missed check-in reminders, leave accrual and year rollover,
automatic draft payroll, probation / contract / document expiry reminders, review reminders, subscription expiry).

- While the server is running, an in-process scheduler runs them (`ENABLE_SCHEDULER=1`, the default).
- On serverless hosting set `ENABLE_SCHEDULER=0` and call `GET /api/cron/all` with `Authorization: Bearer $CRON_SECRET`
  from a scheduler (`vercel.json` already declares a daily Vercel Cron).
- Admins can see every job, its history and a "Run now" button under Settings → Automation.

## Deploying

1. Create a PostgreSQL database (Supabase, Neon, RDS …).
2. Set the environment variables from `.env.example` (`DATABASE_URL`, `DIRECT_URL`, `SESSION_SECRET`, `APP_URL`, `CRON_SECRET`, optional `RESEND_API_KEY`).
3. Apply the schema: `npx prisma db push` (then `npx tsx prisma/seed.ts` if you want the plans and demo data).
4. `npm run build && npm start` (or deploy to Vercel).

Never commit `.env` files or put secrets in `vercel.json`.

## Notes

- Uploaded files are stored in the database (5 MB each), so the app runs on any host without extra storage.
- Without `RESEND_API_KEY`, e-mails are written to the e-mail log (Settings → Automation) instead of being sent.
- The seeded income-tax slabs are the FY 2025-26 salaried slabs; review them under Settings → Payroll & tax each budget.
- Engineering conventions for contributors are in `AGENTS.md`.
