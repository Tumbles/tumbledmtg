"use client";
import { useEffect } from "react";

/** Closes an opened ".pool-warn" list in the deck header on a click elsewhere or on Escape (a second click on its bubble already closes it). */
export function PoolWarnClose() {
  useEffect(() => {
    const close = (except?: Element | null) => document.querySelectorAll<HTMLDetailsElement>(".pool-warn[open]").forEach((d) => { if (d !== except) d.open = false; });
    const onDown = (e: MouseEvent | TouchEvent) => close((e.target as Element | null)?.closest?.(".pool-warn"));
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("touchstart", onDown); document.removeEventListener("keydown", onKey); };
  }, []);
  return null;
}
