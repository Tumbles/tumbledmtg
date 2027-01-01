"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { StackCard } from "../decks/stacks";
import { StackPic } from "../decks/stack-pic";

/**
 * A row that shows its decklist under it while a mouse is on it: every card of the main deck, in the deck's order, as overlapping
 * stacks spread over the full width of the list. The view is fixed-position and ignores the pointer, so the mouse passes through to
 * the rows below it and moving down swaps to the next row's deck. It never covers its own row. Nothing on touch screens.
 * The cards are only mounted on the first hover, so a page with many decks loads no pictures until needed.
 */
const PAD = 10;
const GAP = 8;
const MIN_W = 120; // narrowest card whose name is still readable
const STRIP = 1 / 7; // visible part of a covered card, as a share of the card's width
const TIGHT = 0.128; // the tightest overlap that still shows a name

let active: { close: () => void } | null = null;
let space: HTMLDivElement | null = null;

/** Adds room at the bottom of the page, so a popup taller than the space under the last rows can be scrolled into view. It only grows, so nothing jumps when the mouse leaves. */
function ensureSpace(scrollable: number) {
  if (!space) {
    space = document.createElement("div");
    space.setAttribute("aria-hidden", "true");
    space.style.pointerEvents = "none";
    document.body.appendChild(space);
  }
  // The page must be able to scroll `scrollable` pixels further than where it is: the document has to end that far below the window's bottom
  const contentEnd = document.body.getBoundingClientRect().bottom + window.scrollY - space.offsetHeight;
  const want = window.scrollY + window.innerHeight + scrollable - contentEnd;
  if (want > space.offsetHeight) space.style.height = `${Math.ceil(want)}px`;
}

function arrange(n: number, inner: number, avail: number): { cols: number; f: number; h: number } {
  const maxCols = Math.max(1, Math.floor((inner + GAP) / (MIN_W + GAP)));
  const minCols = Math.min(6, maxCols);
  const height = (cols: number, f: number) => {
    const w = (inner - GAP * (cols - 1)) / cols;
    const k = Math.ceil(n / cols);
    return PAD * 2 + (k - 1) * f * w + 1.4 * w;
  };
  for (const f of [STRIP, TIGHT]) {
    for (let c = minCols; c <= maxCols; c++) if (height(c, f) <= avail) return { cols: c, f, h: height(c, f) };
  }
  return { cols: maxCols, f: TIGHT, h: height(maxCols, TIGHT) };
}

export function DeckHover({ cards, className, style, children }: { cards: StackCard[] | null; className?: string; style?: CSSProperties; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [shape, setShape] = useState({ cols: 6, f: STRIP });

  const place = useCallback(() => {
    const r = row.current, p = pop.current;
    if (!r || !p || !cards) return;
    const rr = r.getBoundingClientRect();
    const list = (r.parentElement ?? r).getBoundingClientRect();
    const vh = window.innerHeight;
    const top = rr.bottom + 4;
    const s = arrange(cards.length, list.width - 2 - PAD * 2, vh - top - 8);
    // how far the page must scroll for the popup to be whole in the window
    const target = top + s.h + 8 - vh;
    if (target > 0) ensureSpace(target);
    p.style.left = `${list.left}px`;
    p.style.width = `${list.width}px`;
    p.style.top = `${top}px`;
    setShape((o) => (o.cols === s.cols && o.f === s.f ? o : { cols: s.cols, f: s.f }));
  }, [cards]);

  useLayoutEffect(() => { if (open) place(); }, [open, mounted, place]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [open, place]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const close = useCallback(() => setOpen(false), []);
  const cols: StackCard[][] = [];
  if (cards) {
    const k = Math.ceil(cards.length / shape.cols);
    for (let i = 0; i < cards.length; i += k) cols.push(cards.slice(i, i + k));
  }

  return (
    <div
      ref={row} className={className} style={style}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(timer.current);
        if (active && active.close !== close) active.close();
        active = { close };
        setMounted(true);
        setOpen(true);
      }}
      onPointerLeave={() => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { setOpen(false); if (active?.close === close) active = null; }, 60); }}
    >
      {children}
      {mounted && cards && cards.length > 0 && (
        <div ref={pop} className={open ? "deck-pop open" : "deck-pop"} aria-hidden="true" style={{ "--cols": cols.length, "--f": shape.f } as CSSProperties}>
          <div className="wall">
            {cols.map((col, i) => (
              <div key={i} className="wall-col">
                <div className="stack-cards" style={{ "--n": col.length } as CSSProperties}>
                  {col.map((c, j) => (
                    <div key={c.key} className={["stack-card", c.bad && "bad"].filter(Boolean).join(" ")} style={{ "--i": j } as CSSProperties}>
                      {c.pic ? <StackPic src={c.pic} alt={c.name} split={c.split} /> : <span className="nopic">{c.name}</span>}
                      {c.note && <span className="watermark">{c.note}</span>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
