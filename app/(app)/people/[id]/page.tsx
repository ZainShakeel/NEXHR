import { requireSession } from "@/lib/session";
import { Profile } from "@/components/people/Profile";

export const metadata = { title: "Employee profile" };

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const { id } = await params;
  const sp = await searchParams;
  // <Profile> scopes the lookup to the company and decides what this viewer may see.
  return <Profile s={s} employeeId={id} base={`/people/${id}`} tab={sp.tab} back={{ href: "/people", label: "Employees" }} />;
}
