"use client";
/** Small interactive recruitment widgets: copy link, stage select, editable rating. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Star } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/format";
import { buttonClass } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { STAGE_LABEL, STAGES, type Stage } from "@/lib/recruitment/constants";

/** Copies `path` (made absolute with the current origin) to the clipboard. */
export function CopyLinkButton({ path, label = "Copy link" }: { path: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <button type="button" className={buttonClass("outline", "sm")}
      onClick={async () => {
        const url = new URL(path, window.location.origin).toString();
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          toast("Link copied");
          setTimeout(() => setCopied(false), 2000);
        } catch { window.prompt("Copy this link", url); }
      }}>
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : label}
    </button>
  );
}

/** Stage dropdown that moves the candidate immediately. HIRED is only reachable through the hire flow. */
export function StageSelect({ candidateId, stage, action, className }: {
  candidateId: string; stage: Stage; action: (candidateId: string, stage: Stage) => Promise<ActionResult>; className?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const locked = stage === "HIRED";
  return (
    <select aria-label="Stage" value={stage} disabled={pending || locked}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value as Stage;
        start(async () => {
          const r = await action(candidateId, next);
          if (r.ok) { if (r.message) toast(r.message); router.refresh(); }
          else toast(r.error ?? "Something went wrong", false);
        });
      }}
      className={cn("h-8 rounded-lg border border-line bg-white px-2 pr-7 text-[13px] text-ink focus:border-brand-500 focus:outline-none disabled:bg-canvas disabled:text-muted", className)}>
      {STAGES.filter((st) => st !== "HIRED" || stage === "HIRED").map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}
    </select>
  );
}

/** Clickable 1-5 star rating; clicking the current value clears it. */
export function RatingInput({ candidateId, rating, action }: { candidateId: string; rating: number | null; action: (candidateId: string, rating: number) => Promise<ActionResult> }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [hover, setHover] = useState(0);
  const shown = hover || rating || 0;
  return (
    <span className="inline-flex items-center gap-0.5" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={pending} aria-label={`Rate ${n} of 5`} onMouseEnter={() => setHover(n)}
          className="rounded p-0.5 disabled:opacity-60"
          onClick={() => start(async () => {
            const r = await action(candidateId, rating === n ? 0 : n);
            if (r.ok) router.refresh(); else toast(r.error ?? "Something went wrong", false);
          })}>
          <Star className={cn("h-5 w-5", n <= shown ? "fill-amber-400 text-amber-400" : "text-slate-300")} />
        </button>
      ))}
      <span className="ml-1.5 text-xs text-muted">{rating ? `${rating}/5` : "Not rated"}</span>
    </span>
  );
}

/** Star rating picker for forms (submits a hidden `name` field). */
export function RatingField({ name, defaultValue = 0 }: { name: string; defaultValue?: number }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <span className="inline-flex items-center gap-0.5">
      <input type="hidden" name={name} value={value || ""} />
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-label={`${n} of 5`} className="rounded p-0.5" onClick={() => setValue(value === n ? 0 : n)}>
          <Star className={cn("h-6 w-6", n <= value ? "fill-amber-400 text-amber-400" : "text-slate-300")} />
        </button>
      ))}
      <span className="ml-1.5 text-xs text-muted">{value ? `${value}/5` : "Select a rating"}</span>
    </span>
  );
}
