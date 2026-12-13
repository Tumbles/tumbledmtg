"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { pictureUrl, type SiteCard } from "@tbld/cards";
import {
  addCategory, addCopy, artLabel, changeFormat, countedEntries, countLabel, deckCounts, defaultArt, deleteCategory, emptyDeck,
  exportDeckText, findById, findByName, FORMATS, fromList, getFormat, isBasicLand, moveCategory, moveRow, parseDeckText,
  lowerCopy, removeCopy, renameCategory, sectionTotal, sortAll, sortGroup, toList, validate, type DeckList, type DeckState, type Place,
  type Visibility,
} from "@tbld/rules";
import { buildIndex, defaultCompare } from "@tbld/search";
import { hideHover, HoverPreview } from "../hover";
import { dnd, PoolPanel, SectionView, type Ctx, type Hovered, type LoadedPool, type Payload } from "./lists";
import { addLocalAutosave, localAutosaves, localDecks, newLocalId, putLocalDeck, removeLocalDeck, type LocalAutosave } from "./local";
import "./builder.css";

export interface StartDeck {
  id: string | null;
  name: string;
  format: string;
  visibility: Visibility;
  description: string;
  list: DeckList | null;
}

export interface OpenRequest {
  autosave: number | null;
  local: string | null;
  localAutosave: string | null;
}

export interface BuilderProps {
  start: StartDeck;
  signedIn: boolean;
  pictureBase: string;
  open: OpenRequest;
}

interface Meta {
  name: string;
  visibility: Visibility;
  description: string;
}

interface History {
  states: DeckState[];
  i: number;
}

type Dialog = null | "import" | "export" | "load" | "autosaves" | "signin" | "description";

const MAX_HISTORY = 2000;
const AUTOSAVE_MS = 30_000;
const snap = (m: Meta, s: DeckState) => JSON.stringify({ ...m, format: s.format, list: toList(s) });
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const json = { "Content-Type": "application/json" };

/** Starting state: the deck from the server, or a deck or autosave kept in this browser. */
function initial(props: BuilderProps) {
  let start = props.start;
  let localId: string | null = null;
  const auto = props.open.localAutosave ? localAutosaves().find((a) => a.id === props.open.localAutosave) : undefined;
  const lid = props.open.local ?? auto?.localId ?? null;
  const local = lid ? localDecks().find((d) => d.id === lid) : undefined;
  if (local) {
    start = { id: null, name: local.name, format: local.format, visibility: local.visibility, description: local.description, list: local.list };
    localId = local.id;
  }
  const meta: Meta = { name: start.name, visibility: start.visibility, description: start.description };
  const base = start.list ? fromList(start.list, start.format) : emptyDeck(start.format);
  const states = auto ? [base, fromList(auto.list, auto.format)] : [base];
  return { hist: { states, i: states.length - 1 }, meta: auto ? { ...meta, name: auto.name } : meta, savedSnap: snap(meta, base), localId };
}

function usePool(): LoadedPool | null {
  const [pool, setPool] = useState<LoadedPool | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/cards.json")
      .then((r) => r.json())
      .then((f: { cards: SiteCard[] }) => {
        if (!live) return;
        const index = buildIndex(f.cards);
        setPool({ cards: f.cards, index, byName: new Map(index.entries.map((e) => [e.nameLc, e])) });
      })
      .catch((e) => console.error("card pool unavailable", e));
    return () => {
      live = false;
    };
  }, []);
  return pool;
}

export default function Builder(props: BuilderProps) {
  const { signedIn, pictureBase } = props;
  const [init] = useState(() => initial(props));
  const [hist, setHist] = useState<History>(init.hist);
  const deck = hist.states[hist.i]!;
  const format = getFormat(deck.format);
  const [meta, setMeta] = useState<Meta>(init.meta);
  const [deckId, setDeckId] = useState<string | null>(props.start.id);
  const localIdRef = useRef<string | null>(init.localId);
  const [savedSnap, setSavedSnap] = useState(init.savedSnap);
  const [status, setStatus] = useState<string | null>(null);
  const [selected, setSelected] = useState<Ctx["selected"]>(null);
  const [sortMode, setSortMode] = useState(false);
  const [dropAt, setDropAtState] = useState<Place | null>(null);
  const [catDrop, setCatDropState] = useState<Ctx["catDrop"]>(null);
  const dropRef = useRef<Place | null>(null);
  const catDropRef = useRef<Ctx["catDrop"]>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dialog, setDialog] = useState<Dialog>(null);
  const [basicsOpen, setBasicsOpen] = useState(false);
  const hovered = useRef<Hovered>(null);
  const pool = usePool();

  const apply = useCallback((op: (s: DeckState) => DeckState) => {
    setHist((h) => {
      const cur = h.states[h.i]!;
      const next = op(cur);
      if (next === cur) return h;
      const states = [...h.states.slice(Math.max(0, h.i + 2 - MAX_HISTORY), h.i + 1), next];
      return { states, i: states.length - 1 };
    });
  }, []);
  const undo = () => setHist((h) => (h.i > 0 ? { ...h, i: h.i - 1 } : h));
  const redo = () => setHist((h) => (h.i < h.states.length - 1 ? { ...h, i: h.i + 1 } : h));

  const lookup = useCallback((n: string) => pool?.byName.get(n.toLowerCase())?.card, [pool]);
  const compare = useCallback(
    (a: string, b: string) => {
      const x = pool?.byName.get(a.toLowerCase());
      const y = pool?.byName.get(b.toLowerCase());
      return x && y ? defaultCompare(x, y) : Number(!x) - Number(!y) || a.localeCompare(b);
    },
    [pool],
  );
  const validation = useMemo(() => (pool ? validate(format, countedEntries(deck), lookup) : null), [pool, format, deck, lookup]);
  const counts = useMemo(() => deckCounts(deck, format), [deck, format]);
  const current = useMemo(() => snap(meta, deck), [meta, deck]);
  const dirty = current !== savedSnap;
  const hasCards = counts.size > 0;

  /** Where a double-click adds a card: the selected category, else the main deck (lands: its Lands category; otherwise a Stuff category if there is one). */
  const destIn = (s: DeckState, card: SiteCard | undefined, useSelection = true): Place => {
    if (useSelection && selected && s.sections[selected.section]?.categories.some((c) => c.id === selected.category)) {
      return { section: selected.section, category: selected.category };
    }
    const f = getFormat(s.format);
    if (card?.types.includes("Land")) {
      const lands = s.sections[f.defaultSection]?.categories.find((c) => c.name.trim().toLowerCase() === "lands");
      if (lands) return { section: f.defaultSection, category: lands.id };
    }
    const stuff = s.sections[f.defaultSection]?.categories.find((c) => c.name.trim().toLowerCase() === "stuff");
    if (stuff) return { section: f.defaultSection, category: stuff.id };
    return { section: f.defaultSection, category: null };
  };

  const addFromPool = (card: SiteCard, art?: string | null) => {
    const a = art === undefined ? defaultArt(card) : art;
    apply((s) => addCopy(s, card.name, destIn(s, card), a));
  };
  const addToRow = (section: string, rowId: string, art?: string | null) =>
    apply((s) => {
      const loc = findById(s, section, rowId);
      return loc ? addCopy(s, loc.row.name, { section, category: loc.category }, art) : s;
    });
  const removeFromRow = (section: string, rowId: string, art?: string | null) => apply((s) => removeCopy(s, section, rowId, art));
  const lowerRow = (section: string, rowId: string, art?: string | null) => apply((s) => lowerCopy(s, section, rowId, art));
  /** Copies of one art of a card across the deck; a row without arts counts as the default art. */
  const artCopies = (card: SiteCard, art: string | null) => {
    let n = 0;
    for (const def of getFormat(deck.format).sections) {
      const loc = findByName(deck, def.id, card.name);
      if (!loc) continue;
      if (loc.row.arts) n += loc.row.arts.filter((x) => (x.art ?? null) === art).reduce((t, x) => t + x.count, 0);
      else if ((defaultArt(card) ?? null) === art) n += loc.row.count;
    }
    return n;
  };
  const removeArt = (card: SiteCard, art: string | null) => {
    apply((s) => {
      for (const def of getFormat(s.format).sections) {
        const loc = findByName(s, def.id, card.name);
        if (loc) return removeCopy(s, def.id, loc.row.id, art);
      }
      return s;
    });
  };
  const removeByName = (name: string) =>
    apply((s) => {
      for (const def of getFormat(s.format).sections) {
        const loc = findByName(s, def.id, name);
        if (loc) return removeCopy(s, def.id, loc.row.id);
      }
      return s;
    });

  const setDropAt = (p: Place | null) => {
    const c = dropRef.current;
    if (c === p || (c && p && c.section === p.section && c.category === p.category && c.index === p.index)) return;
    dropRef.current = p;
    setDropAtState(p);
  };
  const setCatDrop = (p: Ctx["catDrop"]) => {
    const c = catDropRef.current;
    if (c === p || (c && p && c.section === p.section && c.index === p.index)) return;
    catDropRef.current = p;
    setCatDropState(p);
  };
  const endDrag = () => {
    dnd.current = null;
    setDropAt(null);
    setCatDrop(null);
  };
  const startDrag = (p: Payload, e: DragEvent) => {
    dnd.current = p;
    e.dataTransfer.setData("text/plain", "name" in p ? p.name : p.kind);
    e.dataTransfer.effectAllowed = "copyMove";
    hideHover();
  };
  const drop = () => {
    const p = dnd.current;
    const place = dropRef.current;
    const to = catDropRef.current;
    if (p && p.kind !== "cat" && place) {
      if (p.kind === "pool") {
        const c = lookup(p.name);
        apply((s) => addCopy(s, p.name, place, c ? defaultArt(c) : undefined));
      } else if (p.kind === "art") apply((s) => addCopy(s, p.name, place, p.art));
      else apply((s) => moveRow(s, p.section, p.rowId, place, p.art));
    }
    if (p?.kind === "cat" && to?.section === p.section) apply((s) => moveCategory(s, p.section, p.catId, to.index));
    endDrag();
  };

  const newCategory = (section: string) => {
    const id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    apply((s) => addCategory(s, section, "New category", id).state);
    setEditing(id);
  };

  const ctx: Ctx = {
    deck, lookup, pic: (sha) => pictureUrl(pictureBase, sha), marked: validation?.marked ?? new Set(), selected, sortMode, dropAt, catDrop,
    editing, expanded, collapsed,
    select: (section, category) => setSelected((c) => (c?.section === section && c.category === category ? null : { section, category })),
    sortGroup: (section, category) => apply((s) => sortGroup(s, section, category, compare)),
    addToRow, removeFromRow, lowerRow, addFromPool: (c) => addFromPool(c), removeByName, setDropAt, setCatDrop, drop, startDrag, endDrag,
    setHovered: (h) => (hovered.current = h),
    toggleExpand: (id) => setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    }),
    toggleCollapsed: (section) => setCollapsed((c) => ({ ...c, [section]: !c[section] })),
    setEditing,
    rename: (section, id, name) => {
      setEditing(null);
      const n = name.trim();
      if (n) apply((s) => (s.sections[section]?.categories.find((c) => c.id === id)?.name === n ? s : renameCategory(s, section, id, n)));
    },
    deleteCategory: (section, id) => {
      apply((s) => deleteCategory(s, section, id));
      setSelected((c) => (c?.category === id ? null : c));
    },
    newCategory,
  };

  // ----- saving -----

  const persistLocal = () => {
    const id = localIdRef.current ?? newLocalId();
    putLocalDeck({ id, name: meta.name, format: deck.format, visibility: meta.visibility, description: meta.description, list: toList(deck), updatedAt: new Date().toISOString() });
    if (!localIdRef.current) {
      localIdRef.current = id;
      window.history.replaceState(null, "", `/build?local=${id}`);
    }
  };

  /** Saves the deck; returns its ID, or null when it wasn't saved. */
  const save = async (): Promise<string | null> => {
    if (!signedIn) {
      persistLocal();
      setDialog("signin");
      return null;
    }
    const name = meta.name.trim() || "Untitled deck";
    const body = JSON.stringify({ name, visibility: meta.visibility, description: meta.description, format: deck.format, list: toList(deck) });
    setStatus("Saving…");
    const res = await fetch(deckId ? `/api/decks/${deckId}` : "/api/decks", { method: deckId ? "PUT" : "POST", headers: json, body }).catch(() => null);
    if (!res?.ok) {
      setStatus(res?.status === 401 ? "Not saved: sign in again." : "Not saved: the server didn't accept it.");
      return null;
    }
    const saved = { ...meta, name };
    setMeta(saved);
    setSavedSnap(snap(saved, deck));
    setStatus(null);
    let id = deckId;
    if (!id) {
      id = ((await res.json()) as { id: string }).id;
      setDeckId(id);
      window.history.replaceState(null, "", `/decks/${id}/edit`);
    }
    if (localIdRef.current) {
      removeLocalDeck(localIdRef.current);
      localIdRef.current = null;
    }
    return id;
  };

  /** Saves, then adds a locked copy of this version to the public decklists. */
  const publish = async () => {
    if (!signedIn) {
      persistLocal();
      setDialog("signin");
      return;
    }
    if (!window.confirm("Publish this deck? A locked copy of this version joins the public decklists and can never be edited or removed. Your own deck stays private and editable.")) return;
    const id = await save();
    if (!id) return;
    setStatus("Publishing…");
    const res = await fetch(`/api/decks/${id}/publish`, { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      setStatus("Not published: the server didn't accept it.");
      return;
    }
    const { deckId: pub } = (await res.json()) as { deckId: string };
    window.location.href = `/decks/${pub}`;
  };

  // Visitors: the working deck is kept in this browser.
  useEffect(() => {
    if (signedIn || (current === savedSnap && !localIdRef.current)) return;
    const t = setTimeout(persistLocal, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  // Autosave 30 seconds after the last change.
  const lastAuto = useRef(init.savedSnap);
  useEffect(() => {
    if (current === lastAuto.current || current === savedSnap) return;
    const t = setTimeout(() => {
      lastAuto.current = current;
      const name = meta.name.trim() || "Untitled deck";
      const list = toList(deck);
      if (signedIn) {
        fetch("/api/autosaves", { method: "POST", headers: json, body: JSON.stringify({ deckId, name, format: deck.format, list }) }).catch(() => {});
      } else {
        addLocalAutosave({ id: newLocalId(), localId: localIdRef.current, deckId, name, format: deck.format, list, createdAt: new Date().toISOString() });
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const load = (list: DeckList, fmt: string, name: string) => {
    apply(() => fromList(list, fmt));
    setMeta((m) => ({ ...m, name }));
    setSelected(null);
  };

  useEffect(() => {
    const id = props.open.autosave;
    if (!id || !signedIn) return;
    fetch(`/api/autosaves/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((a: { list: DeckList; format: string; name: string } | null) => a && load(a.list, a.format, a.name))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving with unsaved changes asks first.
  const mustWarn = signedIn && (dirty || (!deckId && hasCards));
  useEffect(() => {
    if (!mustWarn) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a[href]");
      if (a && !a.closest(".builder") && !window.confirm("Leave without saving this deck?")) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [mustWarn]);

  /** File > New Deck: an empty deck in the same format, with no history. A signed-in user with unsaved changes is asked first. */
  const newDeck = () => {
    if (mustWarn && !window.confirm("Start a new deck without saving this one?")) return;
    if (!signedIn && (current !== savedSnap || localIdRef.current)) persistLocal(); // a visitor's deck stays in this browser
    const fresh = emptyDeck(deck.format);
    const m: Meta = { name: "", visibility: "private", description: "" };
    setHist({ states: [fresh], i: 0 });
    setMeta(m);
    setDeckId(null);
    localIdRef.current = null;
    setSavedSnap(snap(m, fresh));
    lastAuto.current = snap(m, fresh);
    setSelected(null);
    setSortMode(false);
    setEditing(null);
    setExpanded(new Set());
    setStatus(null);
    window.history.replaceState(null, "", "/build");
  };

  // ----- keyboard and sort mode -----

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (dialog) return;
    const t = e.target as HTMLElement;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
      return;
    }
    if (t.closest("input, textarea, select")) return;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    const plus = e.key === "+" || e.key === "=";
    const minus = e.key === "-" || e.key === "_";
    const h = hovered.current;
    if (mod || e.altKey || !h || (!plus && !minus)) return;
    e.preventDefault();
    if (h.kind === "pool") {
      const c = lookup(h.name);
      if (c) (plus ? addFromPool : (x: SiteCard) => removeByName(x.name))(c);
    } else if (plus) addToRow(h.section, h.rowId, h.art);
    else removeFromRow(h.section, h.rowId, h.art);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  useEffect(() => {
    if (!sortMode) return;
    const off = (e: MouseEvent) => !(e.target as HTMLElement).closest(".deck-lists, .sort-btn") && setSortMode(false);
    window.addEventListener("mousedown", off);
    return () => window.removeEventListener("mousedown", off);
  }, [sortMode]);

  // ----- render -----

  const stateText = status ?? (signedIn ? (dirty ? "Unsaved changes" : deckId ? "Saved" : "") : "Kept in this browser · sign in to save");
  const deckSections = format.sections.filter((s) => s.place === "deck");
  const asideSections = format.sections.filter((s) => s.place === "aside");

  return (
    <div className={cx("builder", sortMode && "sorting")}>
      <PoolPanel ctx={ctx} pool={pool} counts={counts} />
      <div className="db-main">
        <div className="db-header">
          <div className="line">
            <input className="deck-name" value={meta.name} placeholder="Untitled deck" maxLength={100} aria-label="Deck name"
              onChange={(e) => setMeta({ ...meta, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            <select value={deck.format} aria-label="Format" onChange={(e) => { const f = e.target.value; apply((s) => changeFormat(s, f)); setSelected(null); }}>
              {Object.values(FORMATS).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <button type="button" className="link" onClick={() => setDialog("description")}>Description</button>
            <span className={cx("state", dirty && signedIn && "dirty")}>{stateText}</span>
            {deckId && <Link href={`/decks/${deckId}`} className="small">Deck page</Link>}
          </div>
          <div className="line buttons">
            <button type="button" className={cx("secondary icon-btn btn-basics", basicsOpen && "active")} title="Basic lands" aria-label="Basic lands" onClick={() => setBasicsOpen((o) => !o)}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 13.5 6 5l3 5.5 1.5-2.5 4 5.5z" /></svg>
            </button>
            <FileMenu items={[
              { label: "New Deck", run: newDeck },
              { label: "Save", hint: "Ctrl+S", run: () => void save() },
              { label: "Publish…", run: () => void publish() },
              { label: "Load…", run: () => setDialog("load") },
              "-",
              { label: "Import…", run: () => setDialog("import") },
              { label: "Export…", run: () => setDialog("export") },
              { label: "Autosaves…", run: () => setDialog("autosaves") },
            ]} />
            <button type="button" className="secondary icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={undo} disabled={hist.i === 0}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3 2 6.5 5.5 10" /><path d="M2.5 6.5H10a3.5 3.5 0 0 1 0 7H6" /></svg>
            </button>
            <button type="button" className="secondary icon-btn" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" onClick={redo} disabled={hist.i === hist.states.length - 1}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3 14 6.5 10.5 10" /><path d="M13.5 6.5H6a3.5 3.5 0 0 0 0 7h4" /></svg>
            </button>
            <button type="button" className={cx("secondary sort-btn", sortMode && "active")} title="Click, then click a category to sort it. Double-click to sort the whole deck."
              onClick={() => setSortMode((m) => !m)} onDoubleClick={() => { apply((s) => sortAll(s, compare)); setSortMode(false); }}>Sort</button>
            <button type="button" className="secondary" disabled title="Coming later">Analysis</button>
          </div>
          {validation && (
            <div className="validity">
              <span className={validation.problems.length ? "" : "ok"}>{validation.counts.map(countLabel).join(" · ")}</span>
              {validation.problems.length > 0 && (
                <ul className="problems">
                  {validation.problems.map((p) => <li key={p.text} className={p.kind === "online" ? "muted" : "error"}>{p.text}</li>)}
                </ul>
              )}
            </div>
          )}
        </div>
        <div className="deck-lists db-center">
          {deckSections.map((s) => <SectionView key={s.id} ctx={ctx} def={s} />)}
        </div>
      </div>
      {asideSections.map((s) =>
        collapsed[s.id] ? (
          <div key={s.id} className="db-strip deck-lists" title={`Show ${s.label}`} onClick={() => ctx.toggleCollapsed(s.id)}
            onDragOver={(e) => { if (dnd.current && dnd.current.kind !== "cat") { e.preventDefault(); setDropAt({ section: s.id, category: null }); } }}
            onDrop={(e) => { e.preventDefault(); drop(); }}>
            <span>{s.label} ({sectionTotal(deck.sections[s.id])})</span>
          </div>
        ) : (
          <div key={s.id} className="db-aside deck-lists">
            <SectionView ctx={ctx} def={s} aside />
          </div>
        ),
      )}
      {basicsOpen && (
        <BasicsWindow cards={pool?.cards ?? []} pic={ctx.pic} startDrag={startDrag} endDrag={endDrag}
          onAdd={(c, art) => addFromPool(c, art)} onRemove={removeArt} copies={artCopies} onClose={() => setBasicsOpen(false)} />
      )}
      {dialog === "import" && (
        <ImportDialog onClose={() => setDialog(null)} onImport={(text, replace) => {
          const r = parseDeckText(text, format, lookup);
          apply((s) => {
            let out = replace ? emptyDeck(s.format) : s;
            for (const l of r.lines) {
              const place = l.section === getFormat(s.format).defaultSection ? destIn(out, lookup(l.name), false) : { section: l.section, category: null };
              out = addCopy(out, l.name, place, l.art, l.count);
            }
            return out;
          });
          return r.unknown;
        }} />
      )}
      {dialog === "export" && <ExportDialog list={toList(deck)} format={deck.format} lookup={lookup} name={meta.name} onClose={() => setDialog(null)} />}
      {dialog === "load" && <LoadDialog signedIn={signedIn} onClose={() => setDialog(null)} />}
      {dialog === "autosaves" && (
        <AutosavesDialog signedIn={signedIn} onClose={() => setDialog(null)} onOpen={async (a) => {
          setDialog(null);
          if ("list" in a) {
            if (a.localId === localIdRef.current && a.deckId === deckId) load(a.list, a.format, a.name);
            else window.location.href = `/build?localAutosave=${a.id}`;
            return;
          }
          if (a.deckId === deckId) {
            const full = await fetch(`/api/autosaves/${a.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
            if (full) load(full.list, full.format, full.name);
          } else window.location.href = a.deckId ? `/decks/${a.deckId}/edit?autosave=${a.id}` : `/build?autosave=${a.id}`;
        }} />
      )}
      {dialog === "description" && (
        <Modal title="Description" onClose={() => setDialog(null)}>
          <textarea rows={10} value={meta.description} maxLength={5000} onChange={(e) => setMeta({ ...meta, description: e.target.value })} autoFocus />
        </Modal>
      )}
      {dialog === "signin" && <SignInDialog onClose={() => setDialog(null)} />}
      <HoverPreview />
    </div>
  );
}

// ---------- windows and dialogs ----------

function FileMenu({ items }: { items: ("-" | { label: string; hint?: string; run: () => void })[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className={cx("secondary btn-file", open && "active")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>File ▾</button>
      {open && (
        <div className="menu-list" role="menu">
          {items.map((it, i) =>
            it === "-" ? (
              <hr key={i} />
            ) : (
              <button key={it.label} type="button" role="menuitem" onClick={() => { setOpen(false); it.run(); }}>
                <span>{it.label}</span>
                {it.hint && <span className="hint">{it.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Close">×</button>
        </header>
        {children}
      </div>
    </div>
  );
}

function BasicsWindow({ cards, pic, startDrag, endDrag, onAdd, onRemove, copies, onClose }: {
  cards: SiteCard[];
  pic: (sha: string | null | undefined) => string | null;
  startDrag: (p: Payload, e: DragEvent) => void;
  endDrag: () => void;
  onAdd: (c: SiteCard, art: string | null) => void;
  onRemove: (c: SiteCard, art: string | null) => void;
  copies: (c: SiteCard, art: string | null) => number;
  onClose: () => void;
}) {
  const basics = useMemo(() => {
    const order = ["Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"]; // WUBRGC
    const rank = (n: string) => { const i = order.findIndex((o) => n.endsWith(o)); return i < 0 ? order.length : i; };
    return cards.filter(isBasicLand).sort((a, b) => rank(a.name) - rank(b.name));
  }, [cards]);
  const [tab, setTab] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // click outside closes; the toggle button handles its own click
    const h = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (t && !ref.current?.contains(t) && !t.closest("button[aria-label='Basic lands']")) onClose();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [onClose]);
  const c = basics[tab];
  // One tile per art number, in number order. When art was replaced the old picture stays on the card for old decks; the newest one is shown.
  const arts = useMemo(() => {
    if (!c) return [];
    const all = c.basicVersions?.length ? c.basicVersions : [{ picture: c.picture, pictureFile: c.pictureFile }];
    const byNo = new Map<string, { picture: string | null | undefined; pictureFile: string | null | undefined; no: number }>();
    all.forEach((v, i) => { const l = artLabel(v.pictureFile, i); byNo.set(l, { ...v, no: Number(l) }); });
    return [...byNo.values()].sort((x, y) => x.no - y.no);
  }, [c]);
  return (
    <div ref={ref} className="basics-window" role="dialog" aria-label="Basic lands">
      <header>
        <div className="tabs">
          {basics.map((b, i) => (
            <button key={b.name} type="button" className={cx("tab", i === tab && "on")} onClick={() => setTab(i)}>{b.name}</button>
          ))}
        </div>
        <button type="button" className="icon" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="gallery">
        {!c && <p className="muted">Loading…</p>}
        {c && arts.map((a, i) => {
          const src = pic(a.picture);
          const label = `${c.name} ${a.no}`;
          return (
            <div key={a.picture ?? i} className="art" draggable title="Click to add a copy, right-click to remove one, or drag into the deck"
              onDragStart={(e) => startDrag({ kind: "art", name: c.name, art: a.picture ?? null }, e)} onDragEnd={endDrag}
              onClick={() => onAdd(c, a.picture ?? null)}
              onContextMenu={(e) => { e.preventDefault(); onRemove(c, a.picture ?? null); }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {src ? <img src={src} alt={label} loading="lazy" draggable={false} /> : <div className="nopic">{c.name}</div>}
              <b className="artno">{a.no}</b>
              {copies(c, a.picture ?? null) > 0 && <b className="artcount">{copies(c, a.picture ?? null)}</b>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ImportDialog({ onClose, onImport }: { onClose: () => void; onImport: (text: string, replace: boolean) => string[] }) {
  const [text, setText] = useState("");
  const [unknown, setUnknown] = useState<string[] | null>(null);
  const run = (replace: boolean) => {
    const u = onImport(text, replace);
    if (u.length) setUnknown(u);
    else onClose();
  };
  return (
    <Modal title="Import" onClose={onClose}>
      <p className="small muted">Paste a list: one card per line (<code>4 Searing Touch</code>). Cockatrice lists (<code>4 TBLD Searing Touch</code>, <code>SB: 2 …</code>) work too. Lines after <code>Sideboard</code> or <code>Maybeboard</code> go to that section.</p>
      <textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} autoFocus spellCheck={false} />
      <p>
        <input type="file" accept=".txt,.dec,.dek,text/plain" aria-label="Import from a file"
          onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
      </p>
      {unknown && <p className="error">Imported, but these aren't in the card pool and are marked in the deck: {unknown.join(", ")}</p>}
      <div className="buttons">
        <button type="button" disabled={!text.trim()} onClick={() => run(true)}>Replace deck</button>
        <button type="button" className="secondary" disabled={!text.trim()} onClick={() => run(false)}>Add to deck</button>
      </div>
    </Modal>
  );
}

function ExportDialog({ list, format, lookup, name, onClose }: { list: DeckList; format: string; lookup: (n: string) => SiteCard | undefined; name: string; onClose: () => void }) {
  const f = getFormat(format);
  const texts = { plain: exportDeckText(list, f, lookup, "plain") };
  const [copied, setCopied] = useState<string | null>(null);
  const file = (name.trim() || "deck").replace(/[^\w -]+/g, "");
  return (
    <Modal title="Export" onClose={onClose}>
      {(["plain"] as const).map((k) => (
        <div key={k} className="export">
          <div className="buttons">
            <strong>Plain text</strong>
            <button type="button" className="secondary" onClick={() => navigator.clipboard.writeText(texts[k]).then(() => setCopied(k))}>{copied === k ? "Copied" : "Copy"}</button>
            <a className="small" download={`${file}.txt`} href={`data:text/plain;charset=utf-8,${encodeURIComponent(texts[k])}`}>Download</a>
          </div>
          <textarea readOnly rows={8} value={texts[k]} spellCheck={false} />
        </div>
      ))}
    </Modal>
  );
}

type AutosaveItem = { id: number; deckId: string | null; name: string; format: string; createdAt: string } | LocalAutosave;

function AutosavesDialog({ signedIn, onClose, onOpen }: { signedIn: boolean; onClose: () => void; onOpen: (a: AutosaveItem) => void }) {
  const [items, setItems] = useState<AutosaveItem[] | null>(null);
  useEffect(() => {
    if (!signedIn) {
      setItems(localAutosaves());
      return;
    }
    fetch("/api/autosaves")
      .then((r) => r.json())
      .then((r: { autosaves: AutosaveItem[] }) => setItems(r.autosaves))
      .catch(() => setItems([]));
  }, [signedIn]);
  return (
    <Modal title="Autosaves" onClose={onClose}>
      <p className="small muted">The last 50 autosaves{signedIn ? "" : " in this browser"}, newest first. Opening one loads it as unsaved changes.</p>
      {items === null ? <p className="muted">Loading…</p> : items.length === 0 ? <p className="muted">No autosaves yet.</p> : (
        <ul className="autosaves">
          {items.map((a) => (
            <li key={String(a.id)}>
              <button type="button" className="link" onClick={() => onOpen(a)}>{a.name || "Untitled deck"}</button>
              <span className="muted small"> {getFormat(a.format).name} · {new Date(a.createdAt).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

type LoadItem = { id: string; name: string; format: string; at: string };

/** Opens one of the user's decks (or, for a visitor, one kept in this browser) in the builder. The server lists them most recently changed or played first. */
function LoadDialog({ signedIn, onClose }: { signedIn: boolean; onClose: () => void }) {
  const [items, setItems] = useState<LoadItem[] | null>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (!signedIn) {
      setItems(localDecks().map((d) => ({ id: d.id, name: d.name, format: d.format, at: d.updatedAt })));
      return;
    }
    fetch("/api/decks")
      .then((r) => r.json())
      .then((r: { decks: { id: string; name: string; format: string; updatedAt: string }[] }) => setItems(r.decks.map((d) => ({ id: d.id, name: d.name, format: d.format, at: d.updatedAt }))))
      .catch(() => setItems([]));
  }, [signedIn]);
  const q = filter.trim().toLowerCase();
  const shown = items?.filter((d) => d.name.toLowerCase().includes(q));
  return (
    <Modal title="Load a deck" onClose={onClose}>
      <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter your decks" aria-label="Filter decks" autoFocus />
      {shown === undefined ? <p className="muted">Loading…</p> : shown.length === 0 ? <p className="muted">{items!.length ? "No decks match." : "No saved decks yet."}</p> : (
        <ul className="autosaves">
          {shown.map((d) => (
            <li key={d.id}>
              <a href={signedIn ? `/decks/${d.id}/edit` : `/build?local=${d.id}`}>{d.name || "Untitled deck"}</a>
              <span className="muted small"> {getFormat(d.format).name} · {new Date(d.at).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function SignInDialog({ onClose }: { onClose: () => void }) {
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  return (
    <Modal title="Save this deck" onClose={onClose}>
      <p>Sign in or create an account to save this deck to your account. Until then it stays in this browser.</p>
      <div className="buttons">
        <a className="button" href={`/sign-in?next=${next}`}>Sign in</a>
        <a className="button secondary" href={`/sign-up?next=${next}`}>Create an account</a>
      </div>
    </Modal>
  );
}
