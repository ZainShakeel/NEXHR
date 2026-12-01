"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, KeyRound, LogOut, UserCircle } from "lucide-react";
import { Avatar } from "@/components/ui";
import { logout } from "@/app/(auth)/actions";

export function UserMenu({ name, roleLabel, avatarUrl, profileHref = "/me" }: { name: string; roleLabel: string; avatarUrl?: string | null; profileHref?: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 hover:bg-canvas">
        <Avatar name={name} src={avatarUrl} size={32} />
        <span className="hidden text-left sm:block">
          <span className="block max-w-[140px] truncate text-[13px] font-semibold leading-tight text-ink">{name}</span>
          <span className="block text-[11px] leading-tight text-muted">{roleLabel}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-muted" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-52 rounded-xl border border-line bg-white p-1 shadow-lg">
          {profileHref && <Link href={profileHref} onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-canvas"><UserCircle className="h-4 w-4 text-muted" />My profile</Link>}
          <Link href="/account" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-canvas"><KeyRound className="h-4 w-4 text-muted" />Change password</Link>
          <form action={logout}>
            <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut className="h-4 w-4" />Sign out</button>
          </form>
        </div>
      )}
    </div>
  );
}
