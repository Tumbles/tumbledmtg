"use client";
import { useSyncExternalStore, type ReactNode } from "react";

export interface Hover {
  src: string | null;
  name: string;
  x: number;
  y: number;
  /** Drawn over the picture, e.g. "Old version · Mar 2022". */
  note?: string;
}

let current: Hover | null = null;
const subs = new Set<() => void>();

export function showHover(h: Hover | null) {
  current = h;
  subs.forEach((f) => f());
}
export const hideHover = () => showHover(null);

const W = 250;
const H = 349;

/** The card picture beside the cursor. Render once per page. */
export function HoverPreview() {
  const h = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => current,
    () => null,
  );
  if (!h) return null;
  const left = h.x + 24 + W > window.innerWidth ? Math.max(8, h.x - 24 - W) : h.x + 24;
  const top = Math.max(8, Math.min(h.y - H / 2, window.innerHeight - H - 8));
  return (
    <div className="hover-pic" style={{ left, top }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {h.src ? <img src={h.src} alt={h.name} /> : <div className="nopic">{h.name}</div>}
      {h.note && <div className="watermark">{h.note}</div>}
    </div>
  );
}

/** Shows the preview for any descendant with data-name (and data-pic, data-note). For server-rendered lists. */
export function HoverArea({ children, className }: { children: ReactNode; className?: string }) {
  const move = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-name]");
    if (!el) return hideHover();
    showHover({ src: el.dataset.pic || null, name: el.dataset.name!, note: el.dataset.note, x: e.clientX, y: e.clientY });
  };
  return (
    <div className={className} onMouseMove={move} onMouseLeave={hideHover}>
      {children}
      <HoverPreview />
    </div>
  );
}
