"use client";
/** Hiring pipeline board: native HTML5 drag-and-drop between stage columns, plus a stage dropdown on every card. */
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronsLeftRight, Star } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/format";
import { useToast } from "@/components/ui/client";
import { PIPELINE_STAGES, STAGE_DOT, STAGE_LABEL, STAGES, type Stage } from "@/lib/recruitment/constants";

export interface KanbanCard { id: string; name: string; jobTitle: string; rating: number | null; days: number; stage: Stage; source: string }

export function KanbanBoard({ cards, action }: { cards: KanbanCard[]; action: (candidateId: string, stage: Stage) => Promise<ActionResult> }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  const [moved, setMoved] = useState<Record<string, Stage>>({});
  const [over, setOver] = useState<Stage | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  useEffect(() => setMoved({}), [cards]);

  const stageOf = (c: KanbanCard) => moved[c.id] ?? c.stage;
  const move = (id: string, to: Stage) => {
    const card = cards.find((c) => c.id === id);
    if (!card || stageOf(card) === to) return;
    if (card.stage === "HIRED") { toast("This candidate has already been hired.", false); return; }
    if (to === "HIRED") { toast("To hire, open the candidate and use \"Hire and create employee\".", false); return; }
    setMoved((m) => ({ ...m, [id]: to }));
    start(async () => {
      const r = await action(id, to);
      if (r.ok) { if (r.message) toast(r.message); router.refresh(); }
      else { toast(r.error ?? "Something went wrong", false); setMoved((m) => { const n = { ...m }; delete n[id]; return n; }); }
    });
  };
  const dropProps = (stage: Stage) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move" as const; if (over !== stage) setOver(stage); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === stage ? null : o)); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); setDragging(null); const id = e.dataTransfer.getData("text/plain"); if (id) move(id, stage); },
  });

  const column = (stage: Stage) => {
    const list = cards.filter((c) => stageOf(c) === stage);
    return (
      <div key={stage} {...dropProps(stage)}
        className={cn("flex w-[260px] shrink-0 flex-col rounded-xl border bg-canvas/70 transition-colors", over === stage ? "border-brand-400 bg-brand-50" : "border-line")}>
        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
          <span className="flex items-center gap-2 text-[13px] font-semibold text-ink"><span className={cn("h-2 w-2 rounded-full", STAGE_DOT[stage])} />{STAGE_LABEL[stage]}</span>
          <span className="rounded-full bg-white px-2 text-xs font-medium leading-5 text-muted ring-1 ring-line">{list.length}</span>
        </div>
        <div className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
          {list.length === 0 && <div className="grid flex-1 place-items-center rounded-lg border border-dashed border-line px-2 py-6 text-center text-xs text-muted">No candidates</div>}
          {list.map((c) => {
            const locked = c.stage === "HIRED";
            return (
              <div key={c.id} draggable={!locked}
                onDragStart={(e) => { e.dataTransfer.setData("text/plain", c.id); e.dataTransfer.effectAllowed = "move"; setDragging(c.id); }}
                onDragEnd={() => { setDragging(null); setOver(null); }}
                className={cn("rounded-lg border border-line bg-white p-3 shadow-card", !locked && "cursor-grab active:cursor-grabbing", dragging === c.id && "opacity-50")}>
                <Link href={`/recruitment/candidates/${c.id}`} draggable={false} className="block truncate text-sm font-semibold text-ink hover:text-brand-700">{c.name}</Link>
                <div className="truncate text-xs text-muted">{c.jobTitle}</div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-0.5" aria-label={c.rating ? `Rated ${c.rating} of 5` : "Not rated"}>
                    {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn("h-3.5 w-3.5", c.rating && n <= c.rating ? "fill-amber-400 text-amber-400" : "text-slate-200")} />)}
                  </span>
                  <span className="text-xs text-muted">{c.days === 0 ? "Today" : `${c.days}d in pipeline`}</span>
                </div>
                <select aria-label={`Move ${c.name} to stage`} value={stageOf(c)} disabled={locked} onChange={(e) => move(c.id, e.target.value as Stage)}
                  className="mt-2 h-7 w-full rounded-md border border-line bg-white px-2 text-xs text-ink focus:border-brand-500 focus:outline-none disabled:bg-canvas disabled:text-muted">
                  {STAGES.filter((st) => st !== "HIRED" || locked).map((st) => <option key={st} value={st}>{stageOf(c) === st ? STAGE_LABEL[st] : `Move to ${STAGE_LABEL[st]}`}</option>)}
                </select>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const rejected = cards.filter((c) => stageOf(c) === "REJECTED").length;
  return (
    <div className="flex gap-3 overflow-x-auto pb-3">
      {PIPELINE_STAGES.map(column)}
      {showRejected ? (
        <div className="relative">
          {column("REJECTED")}
          <button type="button" onClick={() => setShowRejected(false)} className="absolute right-12 top-2.5 text-xs font-medium text-muted hover:text-ink">Collapse</button>
        </div>
      ) : (
        <button type="button" onClick={() => setShowRejected(true)} {...dropProps("REJECTED")} title="Show rejected candidates"
          className={cn("flex w-12 shrink-0 flex-col items-center gap-3 rounded-xl border py-3 transition-colors", over === "REJECTED" ? "border-red-300 bg-red-50" : "border-line bg-canvas/70 hover:bg-canvas")}>
          <ChevronsLeftRight className="h-4 w-4 text-muted" />
          <span className="rounded-full bg-white px-1.5 text-xs font-medium leading-5 text-muted ring-1 ring-line">{rejected}</span>
          <span className="text-[13px] font-semibold text-ink [writing-mode:vertical-rl]">Rejected</span>
        </button>
      )}
    </div>
  );
}
