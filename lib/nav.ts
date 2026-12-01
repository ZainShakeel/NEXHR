export interface NavItem { href: string; label: string; icon: string; /** all = everyone, manager = managers + admins, admin = OWNER/HR_ADMIN */ for: "all" | "manager" | "admin" }
export interface NavGroup { title: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { title: "", items: [
    { href: "/dashboard", label: "Dashboard", icon: "LayoutDashboard", for: "all" },
    { href: "/me", label: "My Profile", icon: "UserCircle", for: "all" },
    { href: "/announcements", label: "Announcements", icon: "Megaphone", for: "all" },
  ] },
  { title: "People", items: [
    { href: "/people", label: "Employees", icon: "Users", for: "all" },
    { href: "/people/org-chart", label: "Org Chart", icon: "Network", for: "all" },
    { href: "/recruitment", label: "Recruitment", icon: "Briefcase", for: "manager" },
    { href: "/onboarding", label: "Onboarding & Tasks", icon: "ListChecks", for: "all" },
    { href: "/offboarding", label: "Offboarding", icon: "DoorOpen", for: "all" },
  ] },
  { title: "Time", items: [
    { href: "/attendance", label: "Attendance", icon: "Clock", for: "all" },
    { href: "/leave", label: "Leave", icon: "CalendarDays", for: "all" },
  ] },
  { title: "Pay", items: [
    { href: "/payroll", label: "Payroll", icon: "Banknote", for: "all" },
    { href: "/loans", label: "Loans & Advances", icon: "HandCoins", for: "all" },
    { href: "/expenses", label: "Expenses", icon: "Receipt", for: "all" },
  ] },
  { title: "Grow", items: [
    { href: "/performance", label: "Performance", icon: "Target", for: "all" },
  ] },
  { title: "Workplace", items: [
    { href: "/assets", label: "Assets", icon: "Laptop", for: "all" },
    { href: "/documents", label: "Documents & Letters", icon: "FileText", for: "all" },
    { href: "/helpdesk", label: "Helpdesk", icon: "LifeBuoy", for: "all" },
  ] },
  { title: "Company", items: [
    { href: "/reports", label: "Reports", icon: "BarChart3", for: "manager" },
    { href: "/settings", label: "Settings", icon: "Settings", for: "admin" },
  ] },
];

export const SETTINGS_NAV = [
  { href: "/settings/company", label: "Company profile" },
  { href: "/settings/organization", label: "Organization" },
  { href: "/settings/users", label: "Users & roles" },
  { href: "/settings/attendance", label: "Attendance & shifts" },
  { href: "/settings/leave", label: "Leave policies" },
  { href: "/settings/payroll", label: "Payroll & tax" },
  { href: "/settings/checklists", label: "Checklists" },
  { href: "/settings/automation", label: "Automation" },
  { href: "/settings/billing", label: "Plan & billing" },
  { href: "/settings/audit", label: "Audit log" },
];
