import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { REPORTS, loadReport, reportAccess } from "@/lib/reports";
import { ReportView } from "@/components/reports/ReportView";

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  return { title: REPORTS.find((r) => r.slug === report)?.title ?? "Report" };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const [{ report }, sp] = await Promise.all([params, searchParams]);
  if (!REPORTS.some((r) => r.slug === report)) notFound();
  const loaded = await loadReport(s, report, sp);
  // Employees have no reports; managers are sent back to the hub for admin-only reports.
  if (!loaded) redirect((await reportAccess(s)) ? "/reports" : "/dashboard");
  return <ReportView report={loaded} generatedBy={s.name} />;
}
