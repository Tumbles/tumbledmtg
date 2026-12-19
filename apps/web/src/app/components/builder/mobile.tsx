"use client";
import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { pictureUrl, type SiteCard } from "@tbld/cards";
import {
  addCategory, addCopy, artLabel, changeFormat, countedEntries, countLabel, deckCounts, defaultArt, deleteCategory, emptyDeck,
  findById, findByName, FORMATS, fromList, getFormat, isBasicLand, moveCategory, moveRow, parseDeckText, removeCopy,
  renameCategory, sectionTotal, sortAll, toList, validate, type DeckList, type DeckState, type Place, type Row,
} from "@tbld/rules";
import { defaultCompare, search } from "@tbld/search";
import { Mana } from "../mana";
import {
  AutosavesDialog, AUTOSAVE_MS, ExportDialog, ImportDialog, initial, json, LoadDialog, MAX_HISTORY, Modal, SignInDialog, snap, usePool,
  type BuilderProps, type Meta,
} from "./builder";
import { Chips, COLOURS, filterQuery, MVS, NO_FILTERS, realBackSha, type Filters } from "./lists";
import { addLocalAutosave, localAutosaves, newLocalId, putLocalDeck, removeLocalDeck, switchBuilder } from "./local";
import "./builder.css";
import "./mobile.css";

type Tab = "deck" | "add" | "basics";
type Dialog = null | "import" | "export" | "load" | "autosaves" | "signin" | "description" | "menu" | "exit";
type Sheet = null | { kind: "row"; section: string; rowId: string } | { kind: "pool"; name: string } | { kind: "cat"; section: string; catId: string };

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export default function MobileBuilder(props: BuilderProps) {
  const { signedIn, pictureBase } = props;
  const [init] = useState(() => initial(props));
  const [hist, setHist] = useState(init.hist);
  const deck = hist.states[hist.i]!;
  const format = getFormat(deck.format);
  const [meta, setMeta] = useState<Meta>(init.meta);
  const [deckId, setDeckId] = useState<string | null>(props.start.id);
  const localIdRef = useRef<string | null>(init.localId);
  const [savedSnap, setSavedSnap] = useState(init.savedSnap);
  const [status, setStatus] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("deck");
  const [sectionId, setSectionId] = useState(format.defaultSection);
  const [target, setTarget] = useState<{ section: string; category: string | null } | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [showProblems, setShowProblems] = useState(false);
  const pool = usePool();
  const pic = useCallback((sha: string | null | undefined) => pictureUrl(pictureBase, sha), [pictureBase]);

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
  // search and basics state lives here so it survives deck changes
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const dq = useDeferredValue(q);
  const also = filterQuery(f);
  const result = useMemo(() => (pool ? search(pool.index, dq, also) : null), [pool, dq, also]);
  const [limit, setLimit] = useState(100);
  useEffect(() => setLimit(100), [dq, also]);
  const typeOptions = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of pool?.cards ?? []) {
      if (c.status !== "implemented") continue;
      for (const t of [...c.types, ...c.supertypes.filter((s) => s !== "Basic")]) n.set(t, (n.get(t) ?? 0) + 1);
    }
    return [...n].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [pool]);
  // Same order as the search page's Tags menu: NEW, ADDED, CHANGED, content tags, then tags that are also card types.
  const [tagsOpen, setTagsOpen] = useState(false);
  const tags = useMemo(() => {
    if (!pool) return [];
    const { entries, allTags } = pool.index;
    const first = ["new", "added", "changed"];
    const typeWords = new Set(entries.flatMap((e) => e.typeLc.split(/[^\p{L}]+/u).filter(Boolean)));
    const rest = [...allTags].filter((t) => !first.includes(t)).sort();
    return [...first.filter((t) => allTags.has(t)), ...rest.filter((t) => !typeWords.has(t)), ...rest.filter((t) => typeWords.has(t))];
  }, [pool]);
  const addTag = (t: string) => {
    setQ((cur) => `${cur.trimEnd()} is:${t}`.trimStart());
    setTagsOpen(false);
  };
  const basics = useMemo(() => {
    const order = ["Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"];
    const rank = (n: string) => { const i = order.findIndex((o) => n.endsWith(o)); return i < 0 ? order.length : i; };
    return (pool?.cards ?? []).filter(isBasicLand).sort((a, b) => rank(a.name) - rank(b.name));
  }, [pool]);
  const [basicI, setBasicI] = useState(0);
  const basicCard = basics[basicI];
  const basicArts = useMemo(() => {
    const c = basicCard;
    if (!c) return [];
    const all = c.basicVersions?.length ? c.basicVersions : [{ picture: c.picture, pictureFile: c.pictureFile }];
    const byNo = new Map<string, { picture: string | null | undefined; no: number }>();
    all.forEach((v, k) => { const l = artLabel(v.pictureFile, k); byNo.set(l, { picture: v.picture, no: Number(l) }); });
    return [...byNo.values()].sort((x, y) => x.no - y.no);
  }, [basicCard]);
  const sectionDef = format.sections.find((s) => s.id === sectionId) ?? format.sections[0]!;

  /** Where a card added from search goes: the chosen category, else the main deck (lands: its Lands category; otherwise Stuff if there is one). */
  const destIn = (s: DeckState, card: SiteCard | undefined, useTarget = true): Place => {
    if (useTarget && target && s.sections[target.section]) {
      if (target.category === null) return { section: target.section, category: null };
      if (s.sections[target.section]!.categories.some((c) => c.id === target.category)) return { section: target.section, category: target.category };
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
  const removeByName = (name: string) =>
    apply((s) => {
      for (const def of getFormat(s.format).sections) {
        const loc = findByName(s, def.id, name);
        if (loc) return removeCopy(s, def.id, loc.row.id);
      }
      return s;
    });
  const artCopies = (card: SiteCard, art: string | null) => {
    let n = 0;
    for (const def of format.sections) {
      const loc = findByName(deck, def.id, card.name);
      if (!loc) continue;
      if (loc.row.arts) n += loc.row.arts.filter((x) => (x.art ?? null) === art).reduce((t, x) => t + x.count, 0);
      else if ((defaultArt(card) ?? null) === art) n += loc.row.count;
    }
    return n;
  };
  const removeArt = (card: SiteCard, art: string | null) =>
    apply((s) => {
      for (const def of getFormat(s.format).sections) {
        const loc = findByName(s, def.id, card.name);
        if (loc) return removeCopy(s, def.id, loc.row.id, art);
      }
      return s;
    });

  const newCategory = (section: string) => {
    const id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    apply((s) => addCategory(s, section, "New category", id).state);
    setSheet({ kind: "cat", section, catId: id });
  };

  // ----- saving (the same requests as the desktop builder, so a saved deck is identical) -----

  const persistLocal = () => {
    const id = localIdRef.current ?? newLocalId();
    putLocalDeck({ id, name: meta.name, format: deck.format, visibility: meta.visibility, description: meta.description, list: toList(deck), updatedAt: new Date().toISOString() });
    if (!localIdRef.current) {
      localIdRef.current = id;
      window.history.replaceState(null, "", `/build?local=${id}`);
    }
  };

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
    setStatus("Saved");
    setTimeout(() => setStatus((s) => (s === "Saved" ? null : s)), 2500);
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

  useEffect(() => {
    if (signedIn || (current === savedSnap && !localIdRef.current)) return;
    const t = setTimeout(persistLocal, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const lastAuto = useRef(init.savedSnap);
  useEffect(() => {
    if (current === lastAuto.current || current === savedSnap) return;
    const t = setTimeout(() => {
      lastAuto.current = current;
      const name = meta.name.trim() || "Untitled deck";
      const list = toList(deck);
      if (signedIn) fetch("/api/autosaves", { method: "POST", headers: json, body: JSON.stringify({ deckId, name, format: deck.format, list }) }).catch(() => {});
      else addLocalAutosave({ id: newLocalId(), localId: localIdRef.current, deckId, name, format: deck.format, list, createdAt: new Date().toISOString() });
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const load = (list: DeckList, fmt: string, name: string) => {
    apply(() => fromList(list, fmt));
    setMeta((m) => ({ ...m, name }));
    setTarget(null);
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

  const leaving = useRef(false);
  const mustWarn = signedIn && (dirty || (!deckId && hasCards));
  useEffect(() => {
    if (!mustWarn) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [mustWarn]);

  const newDeck = () => {
    if (mustWarn && !window.confirm("Start a new deck without saving this one?")) return;
    if (!signedIn && (current !== savedSnap || localIdRef.current)) persistLocal();
    const fresh = emptyDeck(deck.format);
    const m: Meta = { name: "", visibility: "private", description: "" };
    setHist({ states: [fresh], i: 0 });
    setMeta(m);
    setDeckId(null);
    localIdRef.current = null;
    setSavedSnap(snap(m, fresh));
    lastAuto.current = snap(m, fresh);
    setTarget(null);
    setSheet(null);
    setStatus(null);
    window.history.replaceState(null, "", "/build");
  };

  // ----- render -----

  const stateText = status ?? (signedIn ? (dirty ? "Unsaved changes" : deckId ? "Saved" : "") : "Kept in this browser · sign in to save");
  const openSection = deck.sections[sectionDef.id];
  const problems = validation?.problems ?? [];

  return (
    <div className="mb">
      <header className="mb-top">
        <div className="mb-line">
          <button type="button" className="mb-home" aria-label="Exit deckbuilder" onClick={() => setDialog("exit")}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/logo.svg" alt="TumbledMTG" /></button>
          <input className="mb-name" value={meta.name} placeholder="Untitled deck" maxLength={100} aria-label="Deck name"
            onChange={(e) => setMeta({ ...meta, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          <button type="button" className="mb-btn" onClick={() => setDialog("menu")} aria-label="Menu">☰</button>
        </div>
        <div className="mb-line">
          <button type="button" className="mb-btn" onClick={undo} disabled={hist.i === 0} aria-label="Undo">↶</button>
          <button type="button" className="mb-btn" onClick={redo} disabled={hist.i === hist.states.length - 1} aria-label="Redo">↷</button>
          <button type="button" className="mb-btn" onClick={() => apply((s) => sortAll(s, compare))}>Sort</button>
          <span className="mb-grow" />
          <button type="button" className={cx("mb-btn mb-save", dirty && signedIn && "dirty")} onClick={() => void save()}>Save</button>
          <button type="button" className="mb-btn" onClick={() => setDialog("load")}>Load</button>
          {validation && (
            <button type="button" className={cx("mb-stack", problems.length ? "bad" : "ok")} onClick={() => setShowProblems((v) => !v)}>
              {validation.counts.map((c) => <span key={countLabel(c)}>{countLabel(c)}</span>)}
              <span>{problems.length ? `${problems.length} issue${problems.length > 1 ? "s" : ""} ▾` : "Legal"}</span>
            </button>
          )}
        </div>
        {stateText && stateText !== "Unsaved changes" && stateText !== "Saved" && <div className="mb-status"><span className="mb-state">{stateText}</span></div>}
        {showProblems && problems.length > 0 && (
          <ul className="mb-problems">{problems.map((p) => <li key={p.text} className={p.kind === "online" ? "muted" : "error"}>{p.text}</li>)}</ul>
        )}
      </header>

      <main className="mb-body">
        {tab === "deck" && (
          <>
            <div className="mb-seg">
              {format.sections.map((s) => (
                <button key={s.id} type="button" className={cx(s.id === sectionDef.id && "on")} onClick={() => setSectionId(s.id)}>
                  {s.label} <span>{sectionTotal(deck.sections[s.id])}{s.max !== undefined && s.min === undefined ? `/${s.max}` : ""}</span>
                </button>
              ))}
            </div>
            {openSection && (
              <div className="mb-section">
                {openSection.loose.length > 0 && <div className="mb-cat">{openSection.loose.map((r) => rowLine(r))}</div>}
                {openSection.categories.map((cat, i) => {
                  const n = cat.rows.reduce((t, r) => t + r.count, 0);
                  const key = `${sectionDef.id}/${cat.id}`;
                  const open = !folded.has(key);
                  return (
                    <div key={cat.id} className="mb-cat">
                      <div className={cx("mb-cathead", target?.category === cat.id && "target")}>
                        <button type="button" className="mb-cattoggle" onClick={() => setFolded((f) => { const x = new Set(f); if (x.has(key)) x.delete(key); else x.add(key); return x; })}>
                          <span className="mb-arrow">{open ? "▾" : "▸"}</span>
                          <span className="mb-catname">{cat.name}</span>
                          <span className="mb-catcount">{n}</span>
                        </button>
                        <button type="button" className="mb-more" aria-label={`Options for ${cat.name}`} onClick={() => setSheet({ kind: "cat", section: sectionDef.id, catId: cat.id })}>⋯</button>
                      </div>
                      {open && cat.rows.map((r) => rowLine(r))}
                      {open && cat.rows.length === 0 && <p className="mb-empty">No cards. Add some from the Add cards tab.</p>}
                      
                    </div>
                  );
                })}
                {openSection.loose.length === 0 && openSection.categories.length === 0 && <p className="mb-empty">Nothing here yet. Use the Add cards tab.</p>}
                <button type="button" className="mb-btn mb-wide" onClick={() => newCategory(sectionDef.id)}>+ Category</button>
              </div>
            )}
          </>
        )}
        {tab === "add" && addTab()}
        {tab === "basics" && basicsTab()}
      </main>

      <nav className="mb-tabs">
        {([["deck", "Deck"], ["add", "Add cards"], ["basics", "Basics"]] as const).map(([k, label]) => (
          <button key={k} type="button" className={cx(tab === k && "on")} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>

      {sheetView()}
      {dialog === "menu" && (
        <Sheet title="Menu" onClose={() => setDialog(null)}>
          {([
            ["New deck", () => newDeck()],
            ["Save", () => void save()],
            ["Publish…", () => void publish()],
            ["Load…", () => setDialog("load")],
            ["Description…", () => setDialog("description")],
            ["Import…", () => setDialog("import")],
            ["Export…", () => setDialog("export")],
            ["Autosaves…", () => setDialog("autosaves")],
          ] as [string, () => void][]).map(([label, run]) => (
            <button key={label} type="button" className="mb-item" onClick={() => { setDialog(null); run(); }}>{label}</button>
          ))}
          {deckId && <Link href={`/decks/${deckId}`} className="mb-item">Deck page</Link>}
          <button type="button" className="mb-item" onClick={() => switchBuilder("desktop")}>Switch to non-mobile deckbuilder</button>
        </Sheet>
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
      {dialog === "exit" && (
        <Sheet title="Exit deckbuilder?" onClose={() => setDialog(null)}>
          {mustWarn && <p className="mb-hint">You have unsaved changes. They will be lost.</p>}
          <div className="mb-exit">
            <button type="button" className="mb-btn mb-primary" onClick={() => setDialog(null)}>Stay</button>
            <button type="button" className="mb-btn" onClick={() => { leaving.current = true; window.location.href = "/play"; }}>Exit</button>
          </div>
        </Sheet>
      )}
      {dialog === "signin" && <SignInDialog onClose={() => setDialog(null)} />}
    </div>
  );

  // ----- pieces that use the state above -----

  function rowLine(row: Row) {
    const card = lookup(row.name);
    const bad = validation?.marked.has(row.name);
    return (
      <div key={row.id} className={cx("mb-row", row.count === 0 && "zero", bad && "bad")}>
        <button type="button" className="mb-step" aria-label={`Remove one ${row.name}`} onClick={() => removeFromRow(sectionDef.id, row.id)}>−</button>
        <button type="button" className="mb-rowmain" onClick={() => setSheet({ kind: "row", section: sectionDef.id, rowId: row.id })}>
          <span className="mb-n">{row.count}</span>
          <span className="mb-rname">{row.name}</span>
          {card && <Mana cost={card.cost} />}
        </button>
        <button type="button" className="mb-step" aria-label={`Add one ${row.name}`} onClick={() => addToRow(sectionDef.id, row.id)}>+</button>
      </div>
    );
  }

  /** The card's picture, with `between` (the copy buttons) under the front face and above the back face of a double-faced card. */
  function cardImages({ card, art, between }: { card: SiteCard | undefined; art?: string | null; between: ReactNode }) {
    const front = pic(art ?? card?.picture);
    const back = card && !art ? pic(realBackSha(card)) : null;
    return (
      <>
        <div className="mb-pics" onClick={() => setSheet(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {front ? <img src={front} alt={card?.name ?? ""} /> : <div className="mb-nopic">{card?.name ?? "No picture"}</div>}
        </div>
        {between}
        {back && (
          <div className="mb-pics" onClick={() => setSheet(null)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={back} alt={`${card?.name ?? ""} (back)`} />
          </div>
        )}
      </>
    );
  }

  function sheetView() {
    if (!sheet) return null;
    const close = () => setSheet(null);
    if (sheet.kind === "pool") {
      const card = lookup(sheet.name);
      const n = counts.get(sheet.name.toLowerCase()) ?? 0;
      return (
        <Sheet title={sheet.name} onClose={close}>
          {cardImages({ card, between: (
            <div className="mb-stepper">
              <button type="button" className="mb-step big" onClick={() => removeByName(sheet.name)} disabled={n === 0}>−</button>
              <span>{n} in deck</span>
              <button type="button" className="mb-step big" onClick={() => card && addFromPool(card)}>+</button>
            </div>
          ) })}
        </Sheet>
      );
    }
    if (sheet.kind === "cat") {
      const sec = deck.sections[sheet.section];
      const idx = sec?.categories.findIndex((c) => c.id === sheet.catId) ?? -1;
      const cat = sec?.categories[idx];
      if (!sec || !cat) return null;
      return (
        <Sheet title="Category" onClose={close}>
          <button type="button" className="mb-item danger" onClick={() => {
            apply((s) => deleteCategory(s, sheet.section, cat.id));
            setTarget((t) => (t?.category === cat.id ? null : t));
            close();
          }}>Delete category (its cards stay, uncategorised)</button>
          <button type="button" className="mb-item" disabled={idx === 0} onClick={() => apply((s) => moveCategory(s, sheet.section, cat.id, idx - 1))}>Move up</button>
          <button type="button" className="mb-item" disabled={idx === sec.categories.length - 1} onClick={() => apply((s) => moveCategory(s, sheet.section, cat.id, idx + 2))}>Move down</button>
          <button type="button" className="mb-item" onClick={() => { setTarget({ section: sheet.section, category: cat.id }); setTab("add"); close(); }}>Add cards to this category</button>
          <button type="button" className="mb-btn mb-primary mb-wide" onClick={close}>Done</button>
          <label className="mb-field">Name
            <input type="text" defaultValue={cat.name} maxLength={60} autoFocus onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => { const n = e.currentTarget.value.trim(); if (n && n !== cat.name) apply((s) => renameCategory(s, sheet.section, cat.id, n)); }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </label>
        </Sheet>
      );
    }
    const loc = findById(deck, sheet.section, sheet.rowId);
    if (!loc) return null;
    const row = loc.row;
    const card = lookup(row.name);
    return (
      <Sheet title={row.name} onClose={close}>
        {cardImages({ card, between: (
          <div className="mb-stepper">
            <button type="button" className="mb-step big" onClick={() => removeFromRow(sheet.section, row.id)}>−</button>
            <span>{row.count} in deck</span>
            <button type="button" className="mb-step big" onClick={() => addToRow(sheet.section, row.id)}>+</button>
          </div>
        ) })}
        {row.arts && row.arts.length > 0 && (
          <div className="mb-arts">
            {row.arts.map((a) => (
              <div key={a.art ?? "none"} className="mb-artline">
                <span>Art {card?.basicVersions?.length ? artNo(card, a.art) : ""} ×{a.count}</span>
                <button type="button" className="mb-step" onClick={() => removeFromRow(sheet.section, row.id, a.art)}>−</button>
                <button type="button" className="mb-step" onClick={() => addToRow(sheet.section, row.id, a.art)}>+</button>
              </div>
            ))}
          </div>
        )}
        <h4 className="mb-h">Move to</h4>
        {format.sections.map((s) => (
          <div key={s.id} className="mb-moves">
            <div className="mb-movehead">{s.label}{s.id !== sheet.section && " (moves 1 copy)"}</div>
            {[{ id: null as string | null, name: "No category" }, ...(deck.sections[s.id]?.categories ?? [])].map((c) => (
              <button key={c.id ?? "none"} type="button" className="mb-chip" disabled={s.id === sheet.section && c.id === loc.category}
                onClick={() => { apply((st) => moveRow(st, sheet.section, row.id, { section: s.id, category: c.id })); if (s.id !== sheet.section) setSectionId(s.id); close(); }}>
                {c.name}
              </button>
            ))}
          </div>
        ))}
        <button type="button" className="mb-item danger" onClick={() => { apply((s) => { let out = s; const l = findById(out, sheet.section, row.id); if (l) for (let i = 0; i <= l.row.count; i++) { const x = findById(out, sheet.section, row.id); if (!x) break; out = removeCopy(out, sheet.section, row.id); } return out; }); close(); }}>Remove from deck</button>
      </Sheet>
    );
  }

  function addTab() {
    const places = format.sections.flatMap((s) => (deck.sections[s.id]?.categories ?? []).map((c) => ({ value: `${s.id}|${c.id}`, label: `${s.label} › ${c.name}` })));
    const active = f.colors.length > 0 || f.types.length > 0 || f.mvs.length > 0;
    return (
      <div className="mb-add">
        <label className="mb-field">Adding to
          <select value={target ? `${target.section}|${target.category ?? ""}` : ""} onChange={(e) => { const [section, category] = e.target.value.split("|"); setTarget(section ? { section: section!, category: category || null } : null); }}>
            <option value="">Mainboard</option>
            {format.sections.filter((s) => s.id !== format.defaultSection).map((s) => <option key={s.id} value={`${s.id}|`}>{s.label}</option>)}
            {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
        <div className="mb-line">
          <input type="search" className="mb-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. t:creature mv<=3" aria-label="Search the card pool" />
          <button type="button" className={cx("mb-btn", active && "on")} onClick={() => setFiltersOpen((o) => !o)}>Filters{active ? " •" : ""}</button>
        </div>
        {filtersOpen && (
          <div className="mb-filters">
            <b>Colour</b>
            <Chips options={COLOURS} value={f.colors} onChange={(colors) => setF({ ...f, colors })} render={(c) => <Mana cost={`{${c}}`} />} />
            {(["playable", "exact", "including"] as const).map((m) => (
              <label key={m} className="radio"><input type="radio" checked={f.colorMode === m} onChange={() => setF({ ...f, colorMode: m })} />
                {m === "playable" ? "Playable in these colours" : m === "exact" ? "Exactly these colours" : "Including these colours"}</label>
            ))}
            <b>Type</b>
            <Chips options={typeOptions} value={f.types} onChange={(types) => setF({ ...f, types })} />
            <b>Mana value</b>
            <Chips options={MVS} value={f.mvs} onChange={(mvs) => setF({ ...f, mvs })} render={(v) => (v >= 7 ? "7+" : v)} />
            <b>Tags</b>
            <button type="button" className={cx("mb-btn", tagsOpen && "on")} onClick={() => setTagsOpen((o) => !o)}>Tags ▾</button>
            {tagsOpen && (
              <div className="chips mb-tags">
                {tags.map((t) => <button key={t} type="button" className="chip" onClick={() => addTag(t)}>{t.toUpperCase()}</button>)}
              </div>
            )}
            {active && <button type="button" className="link" onClick={() => setF(NO_FILTERS)}>Clear filters</button>}
          </div>
        )}
        <div className="mb-hint">
          {result ? `${result.cards.length.toLocaleString("en-US")} cards` : "Loading cards…"}
          {result?.warnings.map((w) => <div key={w} className="error">{w}</div>)}
        </div>
        <div className="mb-results" onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) setLimit((l) => l + 100);
        }}>
          {result?.cards.slice(0, limit).map((c) => {
            const n = counts.get(c.name.toLowerCase()) ?? 0;
            return (
              <div key={c.name} className="mb-row">
                <button type="button" className="mb-step" aria-label={`Remove one ${c.name}`} disabled={n === 0} onClick={() => removeByName(c.name)}>−</button>
                <button type="button" className="mb-rowmain" onClick={() => setSheet({ kind: "pool", name: c.name })}>
                  <span className="mb-n">{n || ""}</span>
                  <span className="mb-rname">{c.name}</span>
                  <Mana cost={c.cost} />
                </button>
                <button type="button" className="mb-step" aria-label={`Add one ${c.name}`} onClick={() => addFromPool(c)}>+</button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function basicsTab() {
    const c = basicCard;
    const arts = basicArts;
    return (
      <div className="mb-basics">
        <div className="mb-seg">
          {basics.map((b, k) => <button key={b.name} type="button" className={cx(k === basicI && "on")} onClick={() => setBasicI(k)}>{b.name}</button>)}
        </div>
        <p className="mb-hint">Tap an art to add a copy. Use − on it to remove one.</p>
        <div className="mb-gallery">
          {!c && <p className="muted">Loading…</p>}
          {c && arts.map((a, k) => {
            const src = pic(a.picture);
            const n = artCopies(c, a.picture ?? null);
            return (
              <div key={a.picture ?? k} className="mb-art">
                <button type="button" className="mb-artpic" onClick={() => addFromPool(c, a.picture ?? null)} aria-label={`Add ${c.name} ${a.no}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {src ? <img src={src} alt={`${c.name} ${a.no}`} loading="lazy" /> : <span className="mb-nopic">{c.name}</span>}
                  {n > 0 && <b className="mb-artcount">{n}</b>}
                </button>
                {n > 0 && <button type="button" className="mb-step mb-artminus" aria-label={`Remove ${c.name} ${a.no}`} onClick={() => removeArt(c, a.picture ?? null)}>−</button>}
              </div>
            );
          })}
        </div>
      </div>
    );
  }
}

function artNo(card: SiteCard, art: string | null): string {
  const i = card.basicVersions?.findIndex((v) => v.picture === art) ?? -1;
  return i >= 0 ? artLabel(card.basicVersions![i]!.pictureFile, i) : "";
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="mb-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mb-sheet" role="dialog" aria-label={title}>
        <header><h2>{title}</h2><button type="button" className="mb-btn" onClick={onClose} aria-label="Close">×</button></header>
        <div className="mb-sheetbody">{children}</div>
      </div>
    </div>
  );
}
