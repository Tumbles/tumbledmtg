"use client";
import { useState, useSyncExternalStore, type ReactNode } from "react";

export interface Hover {
  src: string | null;
  /** Back face of a double-faced card, shown beside the front. */
  src2?: string | null;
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

/** The preview's size: 250 x 349 for a portrait card, 349 x 250 for a landscape one (a split card). */
const LONG = 349;
const SHORT = 250;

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
  const [landscape, setLandscape] = useState<{ src: string; yes: boolean } | null>(null);
  if (!h) return null;
  const wide = Boolean(h.src) && landscape?.src === h.src && landscape.yes;
  const W = wide ? LONG : SHORT;
  const H = wide ? SHORT : LONG;
  const left = h.x + 24 + W > window.innerWidth ? Math.max(8, h.x - 24 - W) : h.x + 24;
  const top = Math.max(8, Math.min(h.y - H / 2, window.innerHeight - H - 8));
  const two = Boolean(h.src2);
  const left2 = two ? (h.x + 24 + W * 2 + 8 > window.innerWidth ? Math.max(8, h.x - 24 - W * 2 - 8) : h.x + 24) : left;
  return (
    <div className="hover-pic" onClick={hideHover} style={{ left: left2, top, display: two ? "flex" : undefined, gap: two ? 8 : undefined }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {h.src ? <img src={h.src} alt={h.name} onLoad={(e) => setLandscape({ src: h.src!, yes: e.currentTarget.naturalWidth > e.currentTarget.naturalHeight })} /> : <div className="nopic">{h.name}</div>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {h.src2 && <img src={h.src2} alt={`${h.name} (back)`} />}
      {h.note && <div className="watermark">{h.note}</div>}
    </div>
  );
}

/** Shows the preview for any descendant with data-name (and data-pic, data-note). For server-rendered lists. */
export function HoverArea({ children, className }: { children: ReactNode; className?: string }) {
  // Only the area under the pointer renders the preview, so a page with several areas shows one
  const [inside, setInside] = useState(false);
  const move = (e: React.MouseEvent) => {
    setInside(true);
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-name]");
    if (!el) return hideHover();
    showHover({ src: el.dataset.pic || null, src2: el.dataset.pic2 || null, name: el.dataset.name!, note: el.dataset.note, x: e.clientX, y: e.clientY });
  };
  const leave = () => {
    setInside(false);
    hideHover();
  };
  return (
    <div className={className} onMouseMove={move} onMouseLeave={leave}>
      {children}
      {inside && <HoverPreview />}
    </div>
  );
}
