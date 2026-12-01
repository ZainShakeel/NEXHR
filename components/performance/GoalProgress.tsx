"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/client";
import { buttonClass } from "@/components/ui";
import { updateGoalProgress } from "@/app/(app)/performance/actions";

/** Progress slider with quick-set buttons; saves through the `updateGoalProgress` server action. */
export function GoalProgress({ goalId, progress, disabled }: { goalId: string; progress: number; disabled?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(progress);
  const [pending, start] = useTransition();
  useEffect(() => setValue(progress), [progress]);

  const save = (v: number) =>
    start(async () => {
      const r = await updateGoalProgress(goalId, v);
      if (r.ok) { if (r.message) toast(r.message); router.refresh(); }
      else { toast(r.error ?? "Something went wrong", false); setValue(progress); }
    });
  const dirty = value !== progress;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <input
        type="range" min={0} max={100} step={5} value={value} disabled={disabled || pending} aria-label="Progress"
        onChange={(e) => setValue(Number(e.target.value))}
        className="h-1.5 min-w-[140px] flex-1 cursor-pointer accent-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <span className="w-10 text-right text-sm font-semibold tabular-nums text-ink">{value}%</span>
      {!disabled && (
        <div className="flex items-center gap-1">
          {dirty ? (
            <button type="button" disabled={pending} onClick={() => save(value)} className={buttonClass("primary", "sm")}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </button>
          ) : (
            [25, 50, 75, 100].filter((q) => q !== progress).map((q) => (
              <button key={q} type="button" disabled={pending} onClick={() => { setValue(q); save(q); }}
                className="rounded-md border border-line bg-white px-1.5 py-0.5 text-xs font-medium text-muted hover:bg-canvas hover:text-ink disabled:opacity-50">
                {q === 100 ? "Done" : `${q}%`}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
