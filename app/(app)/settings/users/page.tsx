import type { Prisma, Role } from "@prisma/client";
import { ShieldCheck, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/dates";
import { fullName, humanize } from "@/lib/format";
import { Badge, Button, EmptyState, FilterBar, Input, LinkButton, PageHeader, Person, Section, StatusBadge, Table, TBody, TD, TH, THead, TR, type Tone } from "@/components/ui";
import { ActionButton, AutoSubmitSelect } from "@/components/ui/client";
import { setUserActive } from "./actions";
import { InviteUser, ResetPasswordButton, RoleSelect } from "./UserControls";

export const metadata = { title: "Users & roles" };

const ROLE_ORDER: Role[] = ["OWNER", "HR_ADMIN", "MANAGER", "EMPLOYEE"];
const ROLE_TONE: Record<string, Tone> = { OWNER: "purple", HR_ADMIN: "brand", MANAGER: "blue", EMPLOYEE: "gray" };
const ROLE_LABEL: Record<string, string> = { OWNER: "Owner", HR_ADMIN: "HR admin", MANAGER: "Manager", EMPLOYEE: "Employee" };
const ROLE_HELP: { role: string; text: string }[] = [
  { role: "OWNER", text: "Everything an HR admin can do, plus granting or revoking admin access, transferring ownership and managing the plan. There is always at least one owner." },
  { role: "HR_ADMIN", text: "Runs the whole workspace: employees, attendance, leave, payroll, recruitment, reports and all settings. Cannot change who the admins are." },
  { role: "MANAGER", text: "Everything an employee can do, plus approving leave, attendance and expenses for their reporting line, giving reviews and seeing team reports." },
  { role: "EMPLOYEE", text: "Self-service only: own profile, attendance, leave, payslips, loans, expenses, goals, documents and helpdesk tickets." },
];

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const role = ROLE_ORDER.includes(sp.role as Role) ? (sp.role as Role) : undefined;
  const where: Prisma.UserWhereInput = {
    companyId: s.companyId,
    ...(role ? { role } : {}),
    ...(sp.status === "active" ? { isActive: true } : sp.status === "inactive" ? { isActive: false } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [users, counts] = await Promise.all([
    db.user.findMany({
      where, orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, mustChangePassword: true, employee: { select: { id: true, code: true, firstName: true, lastName: true, designation: { select: { title: true } } } } },
    }),
    db.user.groupBy({ by: ["role"], where: { companyId: s.companyId, isActive: true }, _count: { _all: true } }),
  ]);
  users.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name));
  const owner = s.role === "OWNER";
  const count = (r: string) => counts.find((c) => c.role === r)?._count._all ?? 0;
  const filtered = !!(q || role || sp.status);

  return (
    <div className="space-y-5">
      <PageHeader title="Users & roles" description="Everyone who can sign in to your workspace and what they are allowed to do." actions={<InviteUser canInviteAdmin={owner} />} />

      <Section padded={false} title="Login accounts" description={`${count("OWNER") + count("HR_ADMIN")} admin${count("OWNER") + count("HR_ADMIN") === 1 ? "" : "s"}, ${count("MANAGER")} manager${count("MANAGER") === 1 ? "" : "s"}, ${count("EMPLOYEE")} employee${count("EMPLOYEE") === 1 ? "" : "s"} active`}>
        <div className="px-5 pt-4">
          <FilterBar>
            <Input name="q" defaultValue={q} placeholder="Search name or e-mail" className="w-56" />
            <AutoSubmitSelect name="role" defaultValue={role ?? ""}><option value="">All roles</option>{ROLE_ORDER.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</AutoSubmitSelect>
            <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""}><option value="">Any status</option><option value="active">Active</option><option value="inactive">Deactivated</option></AutoSubmitSelect>
            <Button type="submit" variant="outline">Search</Button>
            {filtered && <LinkButton href="/settings/users" variant="ghost">Clear</LinkButton>}
          </FilterBar>
        </div>
        {users.length === 0 ? <EmptyState icon={<Users />} title="No users found" description={filtered ? "Try a different search or clear the filters." : "Invite a user or add employees to create logins."} /> : (
          <Table>
            <THead><tr><TH>User</TH><TH>Role</TH><TH>Linked employee</TH><TH>Last sign-in</TH><TH>Status</TH><TH className="text-right">Actions</TH></tr></THead>
            <TBody>
              {users.map((u) => {
                const self = u.id === s.userId;
                const privileged = u.role === "OWNER" || u.role === "HR_ADMIN";
                // HR admins manage managers and employees; only an owner can touch admin accounts.
                const canManage = !self && (owner || !privileged);
                const roleOptions = (owner ? ["EMPLOYEE", "MANAGER", "HR_ADMIN", "OWNER"] : ["EMPLOYEE", "MANAGER"]).map((r) => ({ value: r, label: r === "OWNER" && u.role !== "OWNER" ? "Owner (transfer)" : ROLE_LABEL[r] }));
                return (
                  <TR key={u.id}>
                    <TD><Person name={u.name} sub={u.email} /></TD>
                    <TD>
                      {canManage && u.isActive ? <RoleSelect key={u.role} userId={u.id} name={u.name} role={u.role} options={roleOptions} /> : <Badge tone={ROLE_TONE[u.role] ?? "gray"}>{ROLE_LABEL[u.role] ?? humanize(u.role)}</Badge>}
                      {self && <span className="ml-2 text-xs text-muted">You</span>}
                    </TD>
                    <TD>{u.employee ? <Person name={fullName(u.employee)} sub={[u.employee.code, u.employee.designation?.title].filter(Boolean).join(" · ")} href={`/people/${u.employee.id}`} size={28} /> : <span className="text-muted">Not linked</span>}</TD>
                    <TD className="whitespace-nowrap text-muted">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt, s.company.timezone) : "Never"}{u.mustChangePassword && <div className="text-xs text-amber-600">Temporary password</div>}</TD>
                    <TD><StatusBadge status={u.isActive ? "ACTIVE" : "SUSPENDED"} label={u.isActive ? "Active" : "Deactivated"} /></TD>
                    <TD>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canManage ? (
                          <>
                            {u.isActive && <ResetPasswordButton userId={u.id} name={u.name} />}
                            {u.isActive
                              ? <ActionButton action={setUserActive.bind(null, u.id, false)} confirm={`Deactivate ${u.name}? They will be signed out and unable to sign in until reactivated.`} variant="ghost">Deactivate</ActionButton>
                              : <ActionButton action={setUserActive.bind(null, u.id, true)} variant="outline">Activate</ActionButton>}
                          </>
                        ) : <span className="text-xs text-muted">{self ? "Manage from your account page" : "Owner only"}</span>}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="What each role can do">
        <ul className="grid gap-4 sm:grid-cols-2">
          {ROLE_HELP.map((r) => (
            <li key={r.role} className="flex gap-3">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><ShieldCheck className="h-4 w-4" /></span>
              <div><div className="mb-0.5"><Badge tone={ROLE_TONE[r.role]}>{ROLE_LABEL[r.role]}</Badge></div><p className="text-[13px] text-muted">{r.text}</p></div>
            </li>
          ))}
        </ul>
        <p className="mt-4 border-t border-line pt-3 text-[13px] text-muted">Manager permissions follow the reporting line: anyone with direct reports can approve for their team, whatever their role. Employee logins are created automatically when you add an employee.</p>
      </Section>
    </div>
  );
}
