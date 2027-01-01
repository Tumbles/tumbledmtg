"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * A row that drops a stack view of a decklist over the page while a mouse is on it. The view is fixed-position and ignores the
 * pointer, so it never pushes the next rows down and the mouse passes through to them. Nothing on touch screens.
 * The stacks are only mounted on the first hover, so a page with many decks loads no pictures until needed.
 */
export function DeckHover({ preview, className, style, children }: { preview: ReactNode; className?: string; style?: CSSProperties; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  const place = useCallback(() => {
    const r = row.current, p = pop.current;
    if (!r || !p) return;
    const rr = r.getBoundingClientRect();
    p.style.transform = "none";
    p.style.left = `${rr.left}px`;
    p.style.width = `${Math.min(rr.width, 760)}px`; // the stacks size by their width, so set it before measuring
    const h = p.offsetHeight, vh = window.innerHeight;
    let top = rr.bottom + 4;
    if (top + h > vh - 8) {
      const above = rr.top - 4 - h;
      top = above >= 8 ? above : Math.max(8, vh - 8 - h);
    }
    let scale = 1;
    if (h > vh - 16) { scale = (vh - 16) / h; top = 8; }
    p.style.top = `${top}px`;
    p.style.transformOrigin = "top left";
    p.style.transform = scale < 1 ? `scale(${scale})` : "none";
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, mounted, place]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [open, place]);

  return (
    <div
      ref={row} className={className} style={style}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") { setMounted(true); setOpen(true); } }}
      onPointerLeave={() => setOpen(false)}
    >
      {children}
      {mounted && preview && <div ref={pop} className={open ? "deck-pop open" : "deck-pop"} aria-hidden="true">{preview}</div>}
    </div>
  );
}
