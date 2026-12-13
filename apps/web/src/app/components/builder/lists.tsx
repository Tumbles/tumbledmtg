"use client";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { SiteCard } from "@tbld/cards";
import { artLabel, highestArt, sectionTotal, type Category, type DeckState, type Place, type Row, type SectionDef } from "@tbld/rules";
import { search, type IndexedCard, type SearchIndex } from "@tbld/search";
import { hideHover, showHover } from "../hover";
import { Mana } from "../mana";

/** Back face picture of a card that really has one (a double-faced card); adventures and other single-faced cards give null. */
function realBackSha(c: SiteCard): string | null {
  const b = c.backFace;
  return c.layout === "double-faced" && b?.picture && b.picture !== c.picture ? b.picture : null;
}

export type Payload =
  | { kind: "pool"; name: string }
  | { kind: "art"; name: string; art: string | null }
  | { kind: "row"; section: string; rowId: string; art?: string | null }
  | { kind: "cat"; section: string; catId: string };

export type Hovered = { kind: "pool"; name: string } | { kind: "row"; section: string; rowId: string; art?: string | null } | null;

/** The payload of the drag in progress. dataTransfer can't be read during dragover, so it is kept here. */
export const dnd: { current: Payload | null } = { current: null };

export interface LoadedPool {
  cards: SiteCard[];
  index: SearchIndex;
  byName: Map<string, IndexedCard>;
}

export interface Ctx {
  deck: DeckState;
  lookup: (name: string) => SiteCard | undefined;
  pic: (sha: string | null | undefined) => string | null;
  marked: Set<string>;
  selected: { section: string; category: string } | null;
  sortMode: boolean;
  dropAt: Place | null;
  catDrop: { section: string; index: number } | null;
  editing: string | null;
  expanded: Set<string>;
  collapsed: Record<string, boolean>;
  select(section: string, category: string): void;
  sortGroup(section: string, category: string | null): void;
  addToRow(section: string, rowId: string, art?: string | null): void;
  removeFromRow(section: string, rowId: string, art?: string | null): void;
  lowerRow(section: string, rowId: string, art?: string | null): void;
  addFromPool(card: SiteCard): void;
  removeByName(name: string): void;
  setDropAt(p: Place | null): void;
  setCatDrop(p: { section: string; index: number } | null): void;
  drop(): void;
  startDrag(p: Payload, e: DragEvent): void;
  endDrag(): void;
  setHovered(h: Hovered): void;
  toggleExpand(rowId: string): void;
  toggleCollapsed(section: string): void;
  setEditing(id: string | null): void;
  rename(section: string, category: string, name: string): void;
  deleteCategory(section: string, category: string): void;
  newCategory(section: string): void;
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const half = (e: DragEvent) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return e.clientY > r.top + r.height / 2;
};

function artName(card: SiteCard | undefined, art: string | null | undefined): string {
  const i = card?.basicVersions?.findIndex((v) => v.picture === art) ?? -1;
  return i >= 0 ? artLabel(card!.basicVersions![i]!.pictureFile, i) : "";
}

// ---------- Pool ----------

export interface Filters {
  colors: string[];
  colorMode: "playable" | "exact" | "including";
  types: string[];
  mvs: number[];
}
export const NO_FILTERS: Filters = { colors: [], colorMode: "playable", types: [], mvs: [] };

/** The filter buttons as a query that results must also match. `is:online` and no basic lands are always applied. */
export function filterQuery(f: Filters): string {
  const parts = ["is:online", "-t:basic"];
  if (f.colors.length) {
    const letters = f.colors.filter((c) => c !== "C").join("").toLowerCase();
    const colourless = f.colors.includes("C");
    if (!letters) parts.push("c:c");
    else if (f.colorMode === "playable") parts.push(`c<=${letters}`);
    else parts.push(colourless ? `(${f.colorMode === "exact" ? "c=" : "c>="}${letters} or c:c)` : `${f.colorMode === "exact" ? "c=" : "c>="}${letters}`);
  }
  if (f.types.length) parts.push(`(${f.types.map((t) => `t:"${t}"`).join(" or ")})`);
  if (f.mvs.length) parts.push(`(${f.mvs.map((v) => (v >= 7 ? "mv>=7" : `mv=${v}`)).join(" or ")})`);
  return parts.join(" ");
}

function FilterButton({ label, active, children }: { label: string; active: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="filter" ref={ref}>
      <button type="button" className={cx("secondary", active && "active")} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="popup">{children}</div>}
    </div>
  );
}

function Chips<T extends string | number>({ options, value, onChange, render }: { options: readonly T[]; value: T[]; onChange: (v: T[]) => void; render?: (o: T) => ReactNode }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={String(o)} type="button" className={cx("chip", value.includes(o) && "on")} onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])}>
          {render ? render(o) : String(o)}
        </button>
      ))}
    </div>
  );
}

const COLOURS = ["W", "U", "B", "R", "G", "C"] as const;
const MVS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export function PoolPanel({ ctx, pool, counts }: { ctx: Ctx; pool: LoadedPool | null; counts: Map<string, number> }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const dq = useDeferredValue(q);
  const also = filterQuery(f);
  const result = useMemo(() => (pool ? search(pool.index, dq, also) : null), [pool, dq, also]);
  const [limit, setLimit] = useState(150);
  useEffect(() => setLimit(150), [dq, also]);
  const typeOptions = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of pool?.cards ?? []) {
      if (c.status !== "implemented") continue;
      for (const t of [...c.types, ...c.supertypes.filter((s) => s !== "Basic")]) n.set(t, (n.get(t) ?? 0) + 1);
    }
    return [...n].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [pool]);

  const over = (e: DragEvent) => {
    if (dnd.current?.kind !== "row") return;
    e.preventDefault();
    ctx.setDropAt(null);
  };
  const dropped = (e: DragEvent) => {
    const p = dnd.current;
    if (p?.kind !== "row") return;
    e.preventDefault();
    ctx.removeFromRow(p.section, p.rowId, p.art);
    ctx.endDrag();
  };

  return (
    <aside className="db-pool" onDragOver={over} onDrop={dropped}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. t:creature mv<=3" aria-label="Search the card pool" autoFocus />
      <div className="filters">
        <FilterButton label="Colour" active={f.colors.length > 0}>
          <Chips options={COLOURS} value={f.colors} onChange={(colors) => setF({ ...f, colors })} render={(c) => <Mana cost={`{${c}}`} />} />
          <div className="modes">
            {(["playable", "exact", "including"] as const).map((m) => (
              <label key={m} className="radio">
                <input type="radio" checked={f.colorMode === m} onChange={() => setF({ ...f, colorMode: m })} />
                {m === "playable" ? "Playable in these colours" : m === "exact" ? "Exactly these colours" : "Including these colours"}
              </label>
            ))}
          </div>
        </FilterButton>
        <FilterButton label="Type" active={f.types.length > 0}>
          <Chips options={typeOptions} value={f.types} onChange={(types) => setF({ ...f, types })} />
        </FilterButton>
        <FilterButton label="Mana value" active={f.mvs.length > 0}>
          <Chips options={MVS} value={f.mvs} onChange={(mvs) => setF({ ...f, mvs })} render={(v) => (v >= 7 ? "7+" : v)} />
        </FilterButton>
        {(f.colors.length > 0 || f.types.length > 0 || f.mvs.length > 0) && (
          <button type="button" className="link" onClick={() => setF(NO_FILTERS)}>Clear</button>
        )}
      </div>
      <div className="small muted">
        {result ? `${result.cards.length.toLocaleString("en-US")} cards` : "Loading cards…"}
        {result?.warnings.map((w) => <div key={w} className="error">{w}</div>)}
      </div>
      <div className="db-list pool-list" onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) setLimit((l) => l + 150);
      }}>
        {result?.cards.slice(0, limit).map((c) => {
          const n = counts.get(c.name.toLowerCase()) ?? 0;
          return (
            <div
              key={c.name}
              className="db-line"
              draggable
              onDragStart={(e) => ctx.startDrag({ kind: "pool", name: c.name }, e)}
              onDragEnd={ctx.endDrag}
              onDoubleClick={() => ctx.addFromPool(c)}
              onMouseMove={(e) => {
                ctx.setHovered({ kind: "pool", name: c.name });
                showHover({ src: ctx.pic(c.picture), src2: ctx.pic(realBackSha(c)), name: c.name, x: e.clientX, y: e.clientY });
              }}
              onMouseLeave={() => {
                ctx.setHovered(null);
                hideHover();
              }}
            >
              <span className="n">{n > 0 ? n : ""}</span>
              <span className="name">{c.name}</span>
              <Mana cost={c.cost} />
            </div>
          );
        })}
      </div>
    </aside>
  );
}

// ---------- Deck sections ----------

function RowView({ ctx, section, category, row, index, isLast }: { ctx: Ctx; section: string; category: string | null; row: Row; index: number; isLast: boolean }) {
  const card = ctx.lookup(row.name);
  const d = ctx.dropAt;
  const here = d !== null && d.section === section && d.category === category;
  const basic = row.arts !== null;
  const open = basic && row.count > 0 && ctx.expanded.has(row.id);
  const over = (e: DragEvent) => {
    const p = dnd.current;
    if (!p || p.kind === "cat") return;
    e.preventDefault();
    e.stopPropagation();
    ctx.setDropAt({ section, category, index: half(e) ? index + 1 : index });
  };
  const line = (art: string | null | undefined, sub: boolean) => (
    <div
      key={sub ? `a${art}` : "row"}
      className={cx("db-line", sub && "sub")}
      draggable
      onDragStart={(e) => ctx.startDrag({ kind: "row", section, rowId: row.id, art }, e)}
      onDragEnd={ctx.endDrag}
      onDoubleClick={() => ctx.addToRow(section, row.id, art)}
      onContextMenu={(e) => {
        e.preventDefault();
        ctx.lowerRow(section, row.id, art);
      }}
      onClick={() => ctx.sortMode && ctx.sortGroup(section, category)}
      onMouseMove={(e) => {
        ctx.setHovered({ kind: "row", section, rowId: row.id, art });
        showHover({ src: ctx.pic(art ?? (basic ? highestArt(row) : card?.picture)), src2: art || basic ? null : ctx.pic(card ? realBackSha(card) : null), name: row.name, x: e.clientX, y: e.clientY });
      }}
      onMouseLeave={() => {
        ctx.setHovered(null);
        hideHover();
      }}
    >
      {sub ? (
        <>
          <span className="n" />
          <span className="name">{row.name} {artName(card, art)} <span className="muted">×{row.arts!.find((a) => a.art === art)?.count}</span></span>
        </>
      ) : (
        <>
          <span className="n">{row.count}</span>
          <span className="name">
            {basic && (
              <button type="button" className="arrow" aria-label={open ? "Hide arts" : "Show arts"} onClick={(e) => { e.stopPropagation(); ctx.toggleExpand(row.id); }} onDoubleClick={(e) => e.stopPropagation()}>
                {open ? "▾" : "▸"}
              </button>
            )}
            {row.name}
          </span>
          {card && <Mana cost={card.cost} />}
        </>
      )}
    </div>
  );
  return (
    <div
      className={cx("db-row", row.count === 0 && "zero", ctx.marked.has(row.name) && "bad", here && d.index === index && "drop-before", here && isLast && d.index === index + 1 && "drop-after")}
      title={ctx.marked.has(row.name) ? (card ? "Can't be played online yet" : "Not in the card pool") : undefined}
      onDragOver={over}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        ctx.drop();
      }}
    >
      {line(undefined, false)}
      {open && row.arts!.map((a) => line(a.art, true))}
    </div>
  );
}

function Rows({ ctx, section, category, rows }: { ctx: Ctx; section: string; category: string | null; rows: Row[] }) {
  return rows.map((row, i) => <RowView key={row.id} ctx={ctx} section={section} category={category} row={row} index={i} isLast={i === rows.length - 1} />);
}

function CategoryView({ ctx, section, cat, index }: { ctx: Ctx; section: string; cat: Category; index: number }) {
  const selected = ctx.selected?.section === section && ctx.selected.category === cat.id;
  const editing = ctx.editing === cat.id;
  const count = cat.rows.reduce((n, r) => n + r.count, 0);
  const cd = ctx.catDrop?.section === section ? ctx.catDrop : null;
  const d = ctx.dropAt;
  const into = d !== null && d.section === section && d.category === cat.id && d.index === 0;
  const over = (e: DragEvent) => {
    const p = dnd.current;
    // A dragged category is handled by the section, which accepts it anywhere over its list.
    if (!p || p.kind === "cat") return;
    e.preventDefault();
    e.stopPropagation();
    ctx.setDropAt({ section, category: cat.id, index: 0 });
  };
  return (
    <div className="db-cat" data-cat={index}>
      <div
        className={cx("db-marker", selected && "selected", cd?.index === index && "drop-before", into && "drop-into")}
        draggable={!editing}
        onDragStart={(e) => ctx.startDrag({ kind: "cat", section, catId: cat.id }, e)}
        onDragEnd={ctx.endDrag}
        onDragOver={over}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          ctx.drop();
        }}
        onClick={() => (ctx.sortMode ? ctx.sortGroup(section, cat.id) : ctx.select(section, cat.id))}
      >
        <span className="count">{count}</span>
        {editing ? (
          <input
            className="rename"
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            defaultValue={cat.name}
            maxLength={60}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => ctx.rename(section, cat.id, e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") ctx.setEditing(null);
            }}
          />
        ) : (
          <span className="name">{cat.name}</span>
        )}
        <span className="tools">
          <button type="button" className="icon" title="Rename category" onClick={(e) => { e.stopPropagation(); ctx.setEditing(cat.id); }}>✎</button>
          <button type="button" className="icon" title="Delete category (its cards stay, uncategorised)" onClick={(e) => { e.stopPropagation(); ctx.deleteCategory(section, cat.id); }}>×</button>
        </span>
      </div>
      <Rows ctx={ctx} section={section} category={cat.id} rows={cat.rows} />
    </div>
  );
}

const COLUMN_MIN = 260;
const COLUMN_GAP = 18;

/** How many columns of at least `COLUMN_MIN` px fit in the element; it changes with the element's width only. */
function useColumnCount() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [n, setN] = useState(1);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const s = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      setN(Math.max(1, Math.floor((w + COLUMN_GAP) / (COLUMN_MIN + COLUMN_GAP))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, n] as const;
}

/**
 * Where a category dragged over the section's list lands, as an index in its categories: before the category
 * under the pointer in its upper half, after it in its lower half. Between categories or below them, the
 * position is that of the nearest column's next category (or the end, for a column with none).
 */
function categorySlot(body: HTMLElement, x: number, y: number, count: number): number {
  const cols = [...body.querySelectorAll<HTMLElement>(":scope > .db-col")];
  const gap = (c: HTMLElement) => {
    const r = c.getBoundingClientRect();
    return Math.max(r.left - x, x - r.right, 0);
  };
  const col = cols.reduce<HTMLElement | null>((best, c) => (best === null || gap(c) < gap(best) ? c : best), null);
  const cats = col ? [...col.querySelectorAll<HTMLElement>("[data-cat]")] : [];
  for (const c of cats) {
    const r = c.getBoundingClientRect();
    const i = Number(c.dataset.cat);
    if (y < r.top) return i;
    if (y <= r.bottom) return y > r.top + r.height / 2 ? i + 1 : i;
  }
  const last = cats.at(-1);
  return last ? Number(last.dataset.cat) + 1 : count;
}

/** Index of the last category in the column nearest to x, or null when that column has none. */
function lastCatInColumn(body: HTMLElement, x: number): number | null {
  const cols = [...body.querySelectorAll<HTMLElement>(":scope > .db-col")];
  const gap = (c: HTMLElement) => {
    const r = c.getBoundingClientRect();
    return Math.max(r.left - x, x - r.right, 0);
  };
  const col = cols.reduce<HTMLElement | null>((best, c) => (best === null || gap(c) < gap(best) ? c : best), null);
  const last = col ? [...col.querySelectorAll<HTMLElement>("[data-cat]")].at(-1) : undefined;
  return last ? Number(last.dataset.cat) : null;
}

export function SectionView({ ctx, def, aside }: { ctx: Ctx; def: SectionDef; aside?: boolean }) {
  const [bodyRef, columnCount] = useColumnCount();
  const sec = ctx.deck.sections[def.id];
  if (!sec) return null;
  const collapsed = Boolean(def.collapsible && ctx.collapsed[def.id]);
  const total = sectionTotal(sec);
  const limit = def.max !== undefined && def.min === undefined ? `/${def.max}` : "";
  const top: Place = { section: def.id, category: null, index: sec.loose.length };
  const last = sec.categories.at(-1);
  const bottom: Place = last ? { section: def.id, category: last.id, index: last.rows.length } : top;
  const target = (place: Place, head = false) => ({
    onDragOver: (e: DragEvent) => {
      const p = dnd.current;
      if (!p) return;
      if (p.kind === "cat") {
        if (p.section !== def.id) return;
        e.preventDefault();
        const from = sec.categories.findIndex((c) => c.id === p.catId);
        const slot = head ? 0 : categorySlot(e.currentTarget as HTMLElement, e.clientX, e.clientY, sec.categories.length);
        ctx.setCatDrop(slot === from || slot === from + 1 ? null : { section: def.id, index: slot });
        return;
      }
      e.preventDefault();
      // Empty space under a column belongs to that column's last category.
      const t = e.currentTarget as HTMLElement;
      const idx = head ? null : lastCatInColumn(t, e.clientX);
      const cat = idx === null ? undefined : sec.categories[idx];
      ctx.setDropAt(cat ? { section: def.id, category: cat.id, index: cat.rows.length } : place);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      ctx.drop();
    },
  });
  /** The sideboard and the maybeboard collapse; clicking anywhere on their header toggles it. */
  const toggles = Boolean(def.collapsible || aside);
  // A category stays in the column it has in the list, so adding or removing cards moves only the categories below it in that column.
  const columns: ReactNode[][] = Array.from({ length: columnCount }, () => []);
  sec.categories.forEach((c, i) => columns[i % columnCount]!.push(
    <CategoryView key={c.id} ctx={ctx} section={def.id} cat={c} index={i} />,
  ));
  // A category dropped at the end lands under the last category of the column it will be in.
  if (ctx.catDrop?.section === def.id && ctx.catDrop.index === sec.categories.length) {
    columns[sec.categories.length % columnCount]!.push(<div key="end" className="db-end-drop" />);
  }
  return (
    <section className={cx("db-section", `s-${def.id}`, collapsed && "collapsed")}>
      <header
        className={cx("db-section-head", toggles && "toggle")}
        title={toggles ? (collapsed ? `Show ${def.label}` : `Collapse ${def.label}`) : undefined}
        onClick={toggles ? () => ctx.toggleCollapsed(def.id) : undefined}
        {...target(top, true)}
      >
        {toggles && (
          <button type="button" className="icon" aria-label={collapsed ? `Show ${def.label}` : `Collapse ${def.label}`}>
            {aside || collapsed ? "▸" : "▾"}
          </button>
        )}
        <span className="label">{def.label}</span>
        <span className="count">{total}{limit}</span>
        <button type="button" className="link" onClick={(e) => { e.stopPropagation(); ctx.newCategory(def.id); }}>+ Category</button>
        <span className="spacer" />
      </header>
      {!collapsed && (
        <div className="db-list db-section-body" ref={bodyRef} {...target(bottom)}>
          {columns.map((cats, k) => (
            <div className="db-col" key={k}>
              {k === 0 && sec.loose.length > 0 && (
                <div className="db-cat">
                  <Rows ctx={ctx} section={def.id} category={null} rows={sec.loose} />
                </div>
              )}
              {cats}
              {k === 0 && sec.loose.length === 0 && sec.categories.length === 0 && <p className="empty muted">Drag cards here</p>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
