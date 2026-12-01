import { UserCircle } from "lucide-react";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { Profile } from "@/components/people/Profile";

export const metadata = { title: "My profile" };

export default async function MyProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const sp = await searchParams;
  if (!s.employeeId) {
    return (
      <>
        <PageHeader title="My profile" />
        <Card>
          <EmptyState icon={<UserCircle />} title="Your account has no employee profile"
            description="This sign-in manages the workspace but is not linked to an employee record, so there are no personal details, leave or payslips to show."
            action={isAdmin(s) ? <LinkButton href="/people">Go to employees</LinkButton> : undefined} />
        </Card>
      </>
    );
  }
  return <Profile s={s} employeeId={s.employeeId} base="/me" tab={sp.tab} />;
}
