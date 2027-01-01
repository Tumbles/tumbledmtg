"use client";
import { useEffect, useState } from "react";
import type { SiteCard } from "@tbld/cards";
import { Analysis } from "../builder/analysis";

/** The deckbuilder's Analysis popup, on a deck's page. `entries` is the main deck. */
export function AnalysisButton({ entries, backCosts }: { entries: { card: SiteCard; count: number; version?: number | null }[]; backCosts: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  return (
    <>
      <button type="button" className="secondary" onClick={() => setOpen(true)}>Analysis</button>
      {open && (
        <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="modal" role="dialog" aria-label="Analysis" style={{ width: "min(640px, 100%)" }}>
            <button type="button" className="icon close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            <h2>Analysis</h2>
            <Analysis entries={entries} backCosts={backCosts} />
          </div>
        </div>
      )}
    </>
  );
}
