/** Marketing copy shared by the landing and features pages. Everything here describes what the product actually does. */
import { Banknote, BarChart3, Briefcase, CalendarDays, Clock, FileText, HandCoins, Laptop, LifeBuoy, ListChecks, Target, Users, type LucideIcon } from "lucide-react";

export interface ModuleInfo { id: string; icon: LucideIcon; title: string; short: string; intro: string; bullets: string[] }

export const MODULES: ModuleInfo[] = [
  {
    id: "core-hr", icon: Users, title: "Core HR",
    short: "Employee records, documents, job history and a live org chart in one directory.",
    intro: "A single, searchable record for every person in the company, from joining date to the last working day.",
    bullets: [
      "Employee profiles with personal, job, bank and statutory details (CNIC, NTN, EOBI number)",
      "Departments, designations, branches and reporting lines with an org chart",
      "Document storage per employee with expiry dates",
      "Job history for confirmations, promotions, transfers and salary revisions",
      "Emergency contacts, education and previous experience",
      "Role-based access for owners, HR admins, managers and employees",
    ],
  },
  {
    id: "attendance", icon: Clock, title: "Attendance",
    short: "Web check-in with branch geofencing, shifts, late and overtime rules, and regularisation requests.",
    intro: "Attendance that follows your policy: who is on which shift, where they may check in, and what counts as late.",
    bullets: [
      "Check-in and check-out from any browser, on a phone or a desk",
      "Geofencing per branch with a radius in metres; optional remote check-in",
      "Shifts with break time and grace minutes, including night shifts",
      "Late, half-day and overtime calculated from your own thresholds",
      "Requests for missed punches, corrections and work from home with approval",
      "Holiday calendar per branch and configurable weekend days",
    ],
  },
  {
    id: "leave", icon: CalendarDays, title: "Leave",
    short: "Leave types with yearly or monthly accrual, carry-forward, half days and manager approvals.",
    intro: "Balances that keep themselves up to date, so nobody argues about how many days are left.",
    bullets: [
      "Annual, casual, sick, maternity, paternity and unpaid leave ready on day one",
      "Yearly quota or monthly accrual, pro-rated for new joiners",
      "Carry-forward limits and encashable leave types",
      "Half-day leave, notice periods and maximum consecutive days",
      "Approval by the reporting manager with HR as fallback",
      "Working days counted automatically, skipping weekends and holidays",
    ],
  },
  {
    id: "payroll", icon: Banknote, title: "Payroll",
    short: "PKR payroll with salary structures, income-tax slabs, EOBI, provident fund and payslips.",
    intro: "Monthly payroll built for Pakistan: attendance, leave, loans and tax come together in one run.",
    bullets: [
      "Salary structures with basic pay, allowances and deductions",
      "Salaried income-tax slabs per fiscal year, editable in settings",
      "EOBI employee and employer contributions and optional provident fund",
      "Deductions for absences and lates, overtime with your multiplier",
      "One-off bonuses, arrears and fines for a given month",
      "Draft, approve and mark as paid; payslips for every employee",
    ],
  },
  {
    id: "recruitment", icon: Briefcase, title: "Recruitment",
    short: "Job openings, a public careers page, candidate pipeline, interviews and offers.",
    intro: "From an open position to a signed offer without spreadsheets.",
    bullets: [
      "Job openings by department, branch and employment type",
      "A public careers page where candidates apply with a resume",
      "Pipeline stages: applied, screening, interview, offer, hired",
      "Interview scheduling with interviewer feedback and ratings",
      "Offer details with salary and joining date",
      "Convert a hired candidate into an employee record",
    ],
  },
  {
    id: "onboarding", icon: ListChecks, title: "Onboarding and offboarding",
    short: "Checklist templates that assign tasks to HR, the manager and the employee automatically.",
    intro: "Every joiner and leaver gets the same careful process, with tasks that have an owner and a due date.",
    bullets: [
      "Default onboarding checklist applied automatically on hire",
      "Tasks assigned to HR, the reporting manager or the new employee",
      "Resignations and terminations with notice dates and approval",
      "Offboarding checklist for handover, asset return and access removal",
      "Exit interview notes and final settlement breakdown",
    ],
  },
  {
    id: "performance", icon: Target, title: "Performance",
    short: "Goals with progress tracking and review cycles with self and manager ratings.",
    intro: "Lightweight goal setting and reviews that teams actually complete.",
    bullets: [
      "Individual goals with weight, due date and progress",
      "Review cycles for a period with a due date",
      "Self review followed by the manager review",
      "Competency ratings and a final rating per employee",
      "Achievements and improvement areas recorded for the next cycle",
    ],
  },
  {
    id: "loans-expenses", icon: HandCoins, title: "Loans and expenses",
    short: "Loans and advances repaid through payroll, and expense claims with receipts and approval.",
    intro: "Money owed to and by employees, settled through the same payroll run.",
    bullets: [
      "Loan and salary advance requests with approval",
      "Instalments deducted automatically in each payroll month",
      "Running balance and repayment history per loan",
      "Expense categories with optional per-claim limits",
      "Claims with receipt upload, approval and reimbursement through payroll",
    ],
  },
  {
    id: "assets", icon: Laptop, title: "Assets",
    short: "Register laptops, phones and other equipment and track who holds what.",
    intro: "Know where every company asset is, and get it back when someone leaves.",
    bullets: [
      "Asset register with tag, category, serial number and cost",
      "Assign to an employee and record the return",
      "Status for available, assigned, in repair and retired items",
      "Full assignment history per asset",
    ],
  },
  {
    id: "documents", icon: FileText, title: "Documents and letters",
    short: "Company policies with acknowledgement and HR letters generated from templates.",
    intro: "Policies people have actually read, and letters that take seconds instead of an afternoon.",
    bullets: [
      "Policy library with optional employee acknowledgement",
      "Letter templates with placeholders for employee and company details",
      "Experience, employment verification, confirmation and warning letters included",
      "Issued letters kept on the employee record, ready to print",
      "Company announcements for everyone or a single department",
    ],
  },
  {
    id: "helpdesk", icon: LifeBuoy, title: "Helpdesk",
    short: "Employees raise HR, payroll, IT or admin tickets and follow them to resolution.",
    intro: "One queue for employee questions instead of scattered chats and e-mails.",
    bullets: [
      "Tickets by category: HR, payroll, IT, admin and other",
      "Priority levels and assignment to a team member",
      "Comment thread between the employee and the assignee",
      "Open, in progress, resolved and closed statuses",
    ],
  },
  {
    id: "reports", icon: BarChart3, title: "Reports and automation",
    short: "Headcount, attendance, leave and payroll reports, plus scheduled jobs that do the routine work.",
    intro: "Answers for management and background jobs that keep the records correct every day.",
    bullets: [
      "Reports for managers and admins across headcount, attendance, leave and payroll",
      "Daily attendance closing and automatic check-out",
      "Leave accrual each month and balance rollover at year end",
      "Draft payroll generated on the day you choose",
      "In-app notifications and e-mail reminders for pending actions",
      "Audit log of changes made by admins",
    ],
  },
];

export const AUTOMATIONS = [
  { title: "Attendance closes itself", text: "At the end of each day NexHR checks out open sessions and marks absences, leave, holidays and weekends, so the month is ready for payroll." },
  { title: "Leave accrues and rolls over", text: "Monthly accruals are added on schedule, and at the start of a new leave year balances are created with carry-forward applied." },
  { title: "Draft payroll is prepared", text: "On the day of the month you choose, a draft payroll run is generated from attendance, leave, loans and adjustments for you to review." },
  { title: "Reminders reach the right person", text: "Requests waiting for approval and upcoming trial or renewal dates trigger in-app notifications and e-mails, so nothing sits unnoticed." },
];

export const FAQS = [
  { q: "Is there a free trial?", a: "Yes. Every new workspace starts with a 14-day free trial with all modules available. No card is required to sign up." },
  { q: "Does payroll handle Pakistani income tax, EOBI and provident fund?", a: "Yes. Each workspace is created with salaried income-tax slabs per fiscal year, EOBI employee and employer amounts and optional provident fund percentages. You can edit all of them in Settings when the rules change." },
  { q: "Can employees mark attendance from their phone?", a: "Yes. NexHR runs in the browser on phones, tablets and computers. You can require check-in inside a branch geofence, or allow remote check-in for people who work from home or in the field." },
  { q: "How do we pay after the trial?", a: "Choose a plan from Settings, Plan and billing inside your workspace. Our team confirms the payment and activates the plan, monthly or yearly." },
  { q: "Is our data separate from other companies?", a: "Yes. Each company has its own workspace, and every record is scoped to that workspace. Employees see their own data, managers see their reporting line and admins see the company." },
  { q: "Can we change policies such as weekends, late rules and leave quotas?", a: "Yes. Weekend days, grace minutes, half-day thresholds, overtime, leave types, pay day and payroll deductions are all settings you control." },
];
