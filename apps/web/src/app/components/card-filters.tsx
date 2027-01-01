"use client";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { COLOR_MODES, COLOURS, sortOptions, STATS, tagState, traitSort, type Bounds, type Filters, type Range, type SideScores, type SortKey, type SortScores } from "@/lib/card-filters";
import { Mana } from "./mana";
import type { TraitScores } from "@/lib/traits/list";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const LONG_PRESS = 500;

/** Handlers for a button where a click picks and a right click (a long press on touch screens) excludes. */
export function useExclude() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touch = useRef(false);
  const done = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  return (pick: () => void, exclude: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      stop();
      done.current = false;
      touch.current = e.pointerType !== "mouse";
      if (!touch.current) return;
      timer.current = setTimeout(() => {
        done.current = true;
        exclude();
      }, LONG_PRESS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      // Some touch screens send this for a long press too, which must only exclude once
      if (touch.current && done.current) return;
      stop();
      done.current = touch.current;
      exclude();
    },
    onClick: () => {
      if (done.current) done.current = false;
      else pick();
    },
  });
}

export function FilterButton({ label, active, children }: { label: string; active: boolean; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="filter" ref={ref}>
      <button type="button" className={cx("secondary", active && "active")} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="popup">{typeof children === "function" ? children(() => setOpen(false)) : children}</div>}
    </div>
  );
}

export function TextButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="secondary" onClick={onClick}>Text</button>;
}

let traitScoresLoad: Promise<TraitScores | null> | null = null;
const getJson = <T,>(url: string): Promise<T | null> => fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
/** The scores the chosen sort needs, fetched when it is chosen (trait scores only once); empty until they arrive. */
export function useSortScores(sort: SortKey): SortScores {
  const [traits, setTraits] = useState<TraitScores | null>(null);
  const [side, setSide] = useState<SideScores | null>(null);
  const wantsTraits = traitSort(sort) !== null;
  const wantsSide = sort === "side";
  useEffect(() => {
    if (!wantsTraits) return;
    let live = true;
    traitScoresLoad ??= getJson<TraitScores>("/api/trait-scores");
    traitScoresLoad.then((s) => { if (live && s) setTraits(s); else if (!s) traitScoresLoad = null; });
    return () => { live = false; };
  }, [wantsTraits]);
  useEffect(() => {
    if (!wantsSide) return;
    let live = true;
    getJson<SideScores>("/api/side-scores").then((s) => { if (live && s) setSide(s); });
    return () => { live = false; };
  }, [wantsSide]);
  return useMemo(() => ({ traits, side }), [traits, side]);
}

/** The sort drop-down, shared by the card search and both deckbuilders. */
export function SortMenu({ sort, onChange, inline = false }: { sort: SortKey; onChange: (s: SortKey) => void; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const current = sortOptions().find((o) => o.key === sort);
  const label = current ? `Sort: ${current.label}` : "Sort";
  const options = (close: () => void) => (
    <div className="modes">
      {[{ key: "normal" as SortKey, label: "Normal" }, ...sortOptions()].map((o) => (
        <label key={o.key} className="radio">
          <input type="radio" name="sort" checked={sort === o.key} onChange={() => { onChange(o.key); close(); }} />
          {o.label}
        </label>
      ))}
    </div>
  );
  // Inside a scrolling panel (phone deckbuilder) a popup would be cut off, so the options open in place
  if (inline) {
    return (
      <>
        <button type="button" className={cx("mb-btn", (open || sort !== "normal") && "on")} onClick={() => setOpen((o) => !o)}>{label} ▾</button>
        {open && options(() => setOpen(false))}
      </>
    );
  }
  return <FilterButton label={label} active={sort !== "normal"}>{options}</FilterButton>;
}

type Props = { f: Filters; onChange: (f: Filters) => void };

export function ColourFilter({ f, onChange }: Props) {
  return (
    <>
      <div className="chips">
        {COLOURS.map((c) => (
          <button key={c} type="button" className={cx("chip", f.colors.includes(c) && "on")} onClick={() => onChange({ ...f, colors: f.colors.includes(c) ? f.colors.filter((x) => x !== c) : [...f.colors, c] })}>
            <Mana cost={`{${c}}`} />
          </button>
        ))}
      </div>
      <div className="modes">
        {COLOR_MODES.map((m) => (
          <label key={m} className="radio">
            <input type="radio" checked={f.colorMode === m} onChange={() => onChange({ ...f, colorMode: m })} />
            {m === "playable" ? "Playable in these colours" : m === "exact" ? "Exactly these colours" : "Including these colours"}
          </label>
        ))}
      </div>
    </>
  );
}

/** A chip per card type: click to require one of the chosen types, right click to leave a type out. */
export function TypeFilter({ f, onChange, options }: Props & { options: string[] }) {
  const bind = useExclude();
  const without = (list: string[], t: string) => list.filter((x) => x !== t);
  const toggle = (list: string[], t: string) => (list.includes(t) ? without(list, t) : [...list, t]);
  return (
    <div className="chips">
      {options.map((t) => (
        <button
          key={t}
          type="button"
          className={cx("chip", "excludable", f.types.includes(t) && "on", f.notTypes.includes(t) && "not")}
          {...bind(
            () => onChange({ ...f, types: toggle(f.types, t), notTypes: without(f.notTypes, t) }),
            () => onChange({ ...f, types: without(f.types, t), notTypes: toggle(f.notTypes, t) }),
          )}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

/** One track with a handle for the minimum and one for the maximum. A handle at its end of the track is no limit. */
function RangeSlider({ label, bounds: [min, max], value: [lo, hi], onChange }: { label: string; bounds: [number, number]; value: Range; onChange: (v: Range) => void }) {
  const a = Math.min(max, Math.max(min, lo ?? min));
  const b = Math.max(a, Math.min(max, hi ?? max));
  // Handle centres travel from half a handle in from each end of the track
  const at = (share: number) => `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${share})`;
  const share = (v: number) => (v - min) / (max - min);
  const shown = lo === null && hi === null ? "Any" : a === b && lo !== null && hi !== null ? `${a}` : lo === null ? `${b} or less` : hi === null ? `${a} or more` : `${a} to ${b}`;
  return (
    <div className="range">
      <div className="range-head"><span>{label}</span><span className="muted">{shown}</span></div>
      <div className="range-track">
        <div className="range-fill" style={{ left: at(share(a)), right: at(1 - share(b)) }} />
        {/* Past the middle the minimum handle goes on top, so two handles together at the right end can still be pulled apart */}
        <input type="range" min={min} max={max} value={a} aria-label={`Minimum ${label.toLowerCase()}`} style={{ zIndex: a > (min + max) / 2 ? 2 : 1 }}
          onChange={(e) => { const v = Math.min(Number(e.target.value), b); onChange([v <= min ? null : v, hi]); }} />
        <input type="range" min={min} max={max} value={b} aria-label={`Maximum ${label.toLowerCase()}`} style={{ zIndex: 1 }}
          onChange={(e) => { const v = Math.max(Number(e.target.value), a); onChange([lo, v >= max ? null : v]); }} />
      </div>
    </div>
  );
}

export function StatsFilter({ f, onChange, bounds }: Props & { bounds: Bounds }) {
  return (
    <>
      {STATS.map(({ key, label }) => (
        <RangeSlider key={key} label={label} bounds={bounds[key]} value={f[key]} onChange={(v) => onChange({ ...f, [key]: v })} />
      ))}
    </>
  );
}

/** The tags: click to search for one, right click to leave it out; the same again takes it off. Those already in `query` are marked. */
export function TagList({ tags, query, onPick, className = "taglist" }: { tags: string[]; query: string; onPick: (tag: string, exclude: boolean) => void; className?: string }) {
  const bind = useExclude();
  return (
    <div className={className}>
      {tags.map((t) => (
        <button key={t} type="button" className={cx("excludable", className !== "taglist" && "chip", tagState(query, t))} {...bind(() => onPick(t, false), () => onPick(t, true))}>
          {t.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
