"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { deleteRun } from "@/app/(app)/payroll/actions";

/** Deletes a draft payroll run and returns to the list of runs. */
export function DeleteRunButton({ runId, label }: { runId: string; label: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className={buttonClass("ghost", "md", "text-red-600 hover:bg-red-50 hover:text-red-700")}
      onClick={() => {
        if (!window.confirm(`Delete the draft payroll for ${label}? Its payslips will be removed. Adjustments and expense claims are kept for the next run.`)) return;
        start(async () => {
          const r = await deleteRun(runId);
          if (r.ok) { toast(r.message ?? "Draft payroll deleted"); router.push("/payroll?tab=runs"); router.refresh(); }
          else toast(r.error ?? "Something went wrong", false);
        });
      }}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Delete
    </button>
  );
}
