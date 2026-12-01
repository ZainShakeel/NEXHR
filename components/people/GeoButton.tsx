"use client";
import { useState } from "react";
import { Loader2, LocateFixed } from "lucide-react";
import { buttonClass } from "@/components/ui";

/** Fills the `latitude` / `longitude` inputs of the enclosing form from the browser's geolocation. */
export function GeoButton() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} className={buttonClass("outline", "sm")}
        onClick={(e) => {
          const form = e.currentTarget.closest("form");
          if (!form) return;
          if (!("geolocation" in navigator)) { setMsg("Your browser does not support location."); return; }
          setBusy(true); setMsg(null);
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const set = (name: string, v: number) => { const el = form.elements.namedItem(name); if (el instanceof HTMLInputElement) el.value = v.toFixed(6); };
              set("latitude", pos.coords.latitude);
              set("longitude", pos.coords.longitude);
              setBusy(false);
              setMsg(`Location filled (accurate to about ${Math.round(pos.coords.accuracy)} m).`);
            },
            (err) => { setBusy(false); setMsg(err.code === err.PERMISSION_DENIED ? "Location permission was denied." : "Could not read your location. Please enter it manually."); },
            { enableHighAccuracy: true, timeout: 10000 },
          );
        }}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="h-3.5 w-3.5" />}Use my current location
      </button>
      {msg && <span className="text-xs text-muted">{msg}</span>}
    </div>
  );
}
