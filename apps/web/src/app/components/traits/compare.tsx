"use client";
import { changes } from "@tbld/cards/changes";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Question } from "@/lib/traits/chooser";
import { questionKey } from "@/lib/traits/chooser";
import { EQUAL_WEIGHT, TRAITS, WEIGHTS } from "@/lib/traits/list";
import { activePicks, answersKey, buildModel, cardScores, currentGroups, scoringCard, scoringGroups, toResult, traitIndex, versionQuestion, type Model, type Side, type TraitData, type TraitDeck } from "@/lib/traits/model";
import { scaled, type Solution } from "@/lib/traits/solver";
import { HoverArea } from "../hover";
import { Mana } from "../mana";
import type { FromWorker, ToWorker } from "./worker";
import "./traits.css";

async function post<T>(data: object): Promise<T> {
  const res = await fetch("/api/traits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? "That didn't save.");
  return out as T;
}

/** The deck or card that every comparison must involve: that deck, or any deck with that card in the main deck or the sideboard. */
type Lock = { kind: "deck" | "card"; version: number };

export function TraitCompare({ start }: { start: TraitData }) {
  const [data, setData] = useState(start);
  const [queue, setQueue] = useState<Question[]>([]);
  const [none, setNone] = useState(false);
  /** Index of the one trait to ask about; null for all of them. */
  const [only, setOnly] = useState<number | null>(null);
  const [lockedTo, setLockedTo] = useState<Lock | null>(null);
  const [solved, setSolved] = useState<{ data: TraitData; model: Model; solution: Solution } | null>(null);
  const [saving, setBusy] = useState(false);
  /** Whether a version question comes first, decided once per answer. More exact scores that arrive later don't change what is being asked. */
  const [ask, setAsk] = useState<{ data: TraitData; versions: { a: number; b: number } | null } | null>(null);
  const decided = ask?.data === data;
  const busy = saving || !decided;
  const [error, setError] = useState<string | null>(null);
  /** Version answers given on this visit since the last comparison, which Undo takes back first. */
  const [linked, setLinked] = useState(0);
  const model = useMemo(() => buildModel(data), [data]);
  const worker = useRef<Worker | null>(null);
  /** Works the scores out from scratch meanwhile, which takes seconds. */
  const thorough = useRef<Worker | null>(null);
  const run = useRef(0);
  const sent = useRef<{ data: TraitData; model: Model } | null>(null);
  const acting = useRef(false);
  const queueRef = useRef<Question[]>([]);
  queueRef.current = queue;

  useEffect(() => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    const t = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    thorough.current = t;
    t.onmessage = w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.run !== run.current || !sent.current) return;
      if ("solution" in m) {
        if (m.thorough) w.postMessage({ adopt: m.solution, run: m.run } satisfies ToWorker);
        const { data: d, model: mod } = sent.current;
        setSolved({ data: d, model: mod, solution: m.solution });
        setAsk((old) => {
          if (old?.data === d) return old;
          const scoring = scoringGroups(mod, m.solution);
          return { data: d, versions: versionQuestion(d, (v) => scoring.has(mod.groups.get(v)!)) };
        });
        post<{ saved: boolean }>({ op: "result", key: answersKey(d), result: toResult(d, mod, m.solution) }).then((r) => {
          // A newer answer from this tab saves its own scores; otherwise another tab changed something.
          if (!r.saved && m.run === run.current && !acting.current) setError("Your answers changed in another tab. Reload this page.");
        }).catch((err: Error) => setError(err.message));
      } else if (m.question) {
        const q = m.question;
        setQueue((old) => (old.some((x) => questionKey(x) === questionKey(q)) ? old : [...old, q]));
      } else setNone(true);
    };
    t.onerror = w.onerror = () => setError("The score calculation stopped. Reload the page.");
    return () => { w.terminate(); t.terminate(); };
  }, []);

  const choose = useCallback((trait: number | null) => {
    queueRef.current = queueRef.current.filter((q) => trait === null || (q.a.trait === trait && q.b.trait === trait));
    setQueue(queueRef.current);
    setOnly(trait);
    try { localStorage.setItem("traits.only", trait === null ? "" : TRAITS[trait]!.id); } catch { /* storage is off */ }
  }, []);
  const lock = useCallback((to: Lock | null) => {
    setLockedTo(to);
    try { localStorage.setItem("traits.locked", to ? `${to.kind}:${to.version}` : ""); } catch { /* storage is off */ }
  }, []);
  useEffect(() => {
    try {
      const [kind, id] = (localStorage.getItem("traits.locked") ?? "").split(":");
      const version = Number(id);
      if (kind === "deck" && start.decks.some((d) => d.version === version && d.pool && !start.excluded.includes(version))) setLockedTo({ kind, version });
      if (kind === "card" && start.versions[version]) setLockedTo({ kind, version });
    } catch { /* storage is off */ }
  }, [start]);
  /** The decks of which every comparison must involve one; null without a lock. */
  const locked = useMemo(() => {
    if (!lockedTo) return null;
    const card = model.groups.get(lockedTo.version);
    return model.pool.filter((i) => (lockedTo.kind === "deck" ? data.decks[i]!.version === lockedTo.version : [...data.decks[i]!.cards, ...data.decks[i]!.side].some(([v]) => model.groups.get(v) === card)));
  }, [lockedTo, data, model]);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  useEffect(() => {
    const among = lockedRef.current;
    if (!among) return;
    queueRef.current = queueRef.current.filter((q) => among.includes(q.a.deck) || among.includes(q.b.deck));
    setQueue(queueRef.current);
  }, [lockedTo]);
  useEffect(() => {
    try {
      const i = traitIndex(localStorage.getItem("traits.only") ?? "");
      if (i >= 0) choose(i);
    } catch { /* storage is off */ }
  }, [choose]);

  useEffect(() => {
    const asked = model.picks.map((p) => questionKey({ a: p.hi, b: p.lo }));
    const waiting = queueRef.current.map(questionKey);
    sent.current = { data, model };
    run.current++;
    setNone(false);
    if (run.current > 1) thorough.current?.postMessage({ run: run.current, model, skip: [], want: 0, only: null, locked: null, thorough: true } satisfies ToWorker);
    worker.current?.postMessage({ run: run.current, model, skip: [...asked, ...waiting], want: waiting.length ? 0 : 1, only, locked } satisfies ToWorker);
  }, [data, model, only, locked]);

  const act = useCallback(async (fn: () => Promise<void>) => {
    acting.current = true;
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { acting.current = false; setBusy(false); }
  }, []);

  const picks = activePicks(data);
  // Until the next question is decided, the answered one stays in view.
  const shown = useRef<{ question?: Question; versions: { a: number; b: number } | null }>({ versions: null });
  if (decided) shown.current = { question: queue[0], versions: ask.versions };
  const { question, versions } = shown.current;
  // Decklists are sorted by the scores from when the question came up, so they don't move while it is on screen.
  const asked = question ? questionKey(question) : "";
  const sorting = useRef<{ asked: string; from: typeof solved }>({ asked: "", from: null });
  if (sorting.current.asked !== asked || !sorting.current.from) sorting.current = { asked, from: solved };
  const sortBy = sorting.current.from;
  /** Points of a card, in the main deck or the sideboard, for the traits being asked about, added together. */
  const points = useMemo(() => {
    if (!sortBy || !asked) return () => 0;
    const traits = [...new Set(asked.split("|").map((x) => Number.parseInt(x, 10)))].map((t) => cardScores(sortBy.model, sortBy.solution, t));
    return (version: number, side: boolean) => Math.round(100 * traits.reduce((n, x) => n + x[scoringCard(sortBy.model, version, side)]!, 0));
  }, [sortBy, asked]);
  const side = (s: Question["a"]): Side => ({ trait: TRAITS[s.trait]!.id, deck: data.decks[s.deck]!.version });
  const next = () => {
    queueRef.current = queueRef.current.slice(1);
    setQueue(queueRef.current);
    window.scrollTo({ top: 0 });
  };
  /** Puts a question back in front, after its answer was taken back. */
  const askAgain = (a: Side, b: Side) => {
    const place = (s: Side) => ({ trait: traitIndex(s.trait), deck: data.decks.findIndex((d) => d.version === s.deck) });
    const q = { a: place(a), b: place(b) };
    queueRef.current = [q, ...queueRef.current.filter((x) => questionKey(x) !== questionKey(q))];
    setQueue(queueRef.current);
  };
  const answer = (hi: Question["a"], lo: Question["a"], weight: number, equal = false) => act(async () => {
    const pick = { weight, equal, hi: side(hi), lo: side(lo) };
    const { id } = await post<{ id: number }>({ op: "pick", ...pick });
    next();
    setLinked(0);
    setData((d) => ({ ...d, picks: [...d.picks, { id, ...pick }] }));
  });
  const undo = () => act(async () => {
    if (linked) {
      const l = data.links.at(-1)!;
      await post({ op: "unlink", a: l.a, b: l.b });
      setLinked(linked - 1);
      setData((d) => ({ ...d, links: d.links.slice(0, -1) }));
      return;
    }
    const last = picks.at(-1)!;
    await post({ op: "undo", id: last.id });
    askAgain(last.hi, last.lo);
    setData((d) => ({ ...d, picks: d.picks.filter((p) => p.id !== last.id) }));
  });
  const link = (same: boolean) => act(async () => {
    await post({ op: "versions", ...versions!, same });
    setLinked(linked + 1);
    setData((d) => ({ ...d, links: [...d.links, { ...versions!, same }] }));
  });

  const exclude = (deck: TraitDeck, excluded: boolean) => act(async () => {
    await post({ op: "exclude", deck: deck.version, excluded });
    if (excluded) {
      if (lockedTo?.kind === "deck" && deck.version === lockedTo.version) lock(null);
      const at = data.decks.indexOf(deck);
      queueRef.current = queueRef.current.filter((q) => q.a.deck !== at && q.b.deck !== at);
      setQueue(queueRef.current);
    }
    setData((d) => ({ ...d, excluded: excluded ? [...d.excluded, deck.version] : d.excluded.filter((v) => v !== deck.version) }));
  });
  const excludeButton = (d: TraitDeck) => (
    <p className="tc-exclude"><button type="button" className="link small" disabled={busy} title="Never ask about this deck, and take its comparisons out of the scores" onClick={() => exclude(d, true)}>Exclude this deck</button></p>
  );

  /** Strongest on the outside, on both sides. */
  const buttons = (label: string, hi: Question["a"], lo: Question["a"], right: boolean) => (
    <div className="tc-buttons">
      {(right ? [...WEIGHTS].reverse() : WEIGHTS).map((w) => <button key={w} type="button" disabled={busy} aria-label={`${label}, ${w}x`} onClick={() => answer(hi, lo, w)}>{w}x</button>)}
    </div>
  );

  const equalButton = question && <div className="tc-equal"><button type="button" disabled={busy} aria-label="Equal" title="These should be within 5 points of each other (0.1x)" onClick={() => answer(question.a, question.b, EQUAL_WEIGHT, true)}>=</button></div>;

  let body;
  if (versions) {
    const [a, b] = [data.versions[versions.a]!, data.versions[versions.b]!];
    body = (
      <>
        <h2 className="tc-ask">Should these two versions of {b.name} count as the same card for scoring?</h2>
        <div className="tc-versions">
          {[a, b].map((v) => (
            <figure key={v.no}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {v.pic ? <img src={v.pic} alt={v.name} /> : <div className="nopic">{v.name}</div>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {a.back !== b.back && (v.pic2 ? <img src={v.pic2} alt={`Back of ${v.name}`} /> : <div className="nopic">No back on record</div>)}
              <figcaption className="muted small">From {v.from}</figcaption>
            </figure>
          ))}
        </div>
        <div className="tc-buttons">
          <button type="button" disabled={busy} onClick={() => link(true)}>Same card</button>
          <button type="button" disabled={busy} onClick={() => link(false)}>Different cards</button>
        </div>
        {a.rules && b.rules && (
          <ul className="tc-changes">
            {changes(a.rules, b.rules).map((c) => (
              <li key={c.label}>
                <b>{c.label}</b>{" "}
                {c.pieces
                  ? c.pieces.map((p, i) => <Fragment key={i}>{p.kind === "old" ? <del>{p.text}</del> : p.kind === "new" ? <ins>{p.text}</ins> : p.text} </Fragment>)
                  : /cost$/i.test(c.label) ? <>{c.from ? <Mana cost={c.from} /> : "none"} → {c.to ? <Mana cost={c.to} /> : "none"}</> : `${c.from || "none"} → ${c.to || "none"}`}
              </li>
            ))}
          </ul>
        )}
      </>
    );
  } else if (!question) body = <p className="muted">{none ? `There are no more ${only === null ? "" : `${TRAITS[only]!.name} `}questions to ask${lockedTo ? ` about the locked ${lockedTo.kind}` : ""}.` : "Choosing a question…"}</p>;
  else if (question.a.trait === question.b.trait) {
    const t = TRAITS[question.a.trait]!;
    // Versions that count as the same card for scoring are the same card here too.
    const cardsOf = (at: number) => {
      const m = new Map<number, number>();
      for (const side of [false, true]) for (const [v, n] of data.decks[at]![side ? "side" : "cards"]) m.set(scoringCard(model, v, side), (m.get(scoringCard(model, v, side)) ?? 0) + n);
      return m;
    };
    const [inA, inB] = [cardsOf(question.a.deck), cardsOf(question.b.deck)];
    const shared = (version: number, side: boolean) => {
      const [x, y] = [inA.get(scoringCard(model, version, side)), inB.get(scoringCard(model, version, side))];
      return x && y ? (x === y ? "equal" : "differs") : null;
    };
    body = (
      <>
        <h2 className="tc-ask">Which is more {t.name}?</h2>
        <div className="tc-pair">
          {[[question.a, question.b], [question.b, question.a]].map(([me, other]) => {
            const d = data.decks[me!.deck]!;
            const right = me === question.b;
            const score = solved && <span className="tc-score" title={`${t.name} score now`}>{pct(scaled(solved.solution.raw[me!.trait]![me!.deck]!, solved.solution.top[me!.trait]!))}</span>;
            return (
              <section key={d.version}>
                <h3>{!right && score}<Link href={`/decks/${d.id}`} target="_blank">{d.name}</Link>{right && score}</h3>
                {buttons(d.name, me!, other!, right)}
                {excludeButton(d)}
                <DeckCards deck={d} data={data} points={points} shared={shared} />
              </section>
            );
          })}
          {equalButton}
        </div>
      </>
    );
  } else {
    const d = data.decks[question.a.deck]!;
    body = (
      <>
        <h2 className="tc-ask">Which should be higher for <Link href={`/decks/${d.id}`} target="_blank">{d.name}</Link>?</h2>
        <div className="tc-pair">
          {[[question.a, question.b], [question.b, question.a]].map(([me, other]) => {
            const t = TRAITS[me!.trait]!;
            return <section key={t.id}><h3>{t.name}</h3>{buttons(t.name, me!, other!, me === question.b)}</section>;
          })}
          {equalButton}
        </div>
        {excludeButton(d)}
        <DeckCards deck={d} data={data} points={points} />
      </>
    );
  }

  return (
    <div className="tc-page">
    <div className="tc">
      <div className="tc-top">
        <select aria-label="Trait to compare" value={only === null ? "" : TRAITS[only]!.id} onChange={(e) => choose(e.target.value ? traitIndex(e.target.value) : null)}>
          <option value="">All traits</option>
          {TRAITS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <span className="muted small">{picks.length} {picks.length === 1 ? "comparison" : "comparisons"}{solved?.solution.conflict ? " · some conflict, so weights decide" : ""}</span>
        <button type="button" className="link" disabled={busy || (!picks.length && !linked)} onClick={undo}>Undo last</button>
      </div>
      {lockedTo && <p className="tc-locked small">Every comparison includes {lockedTo.kind === "deck" ? <b>{data.decks.find((d) => d.version === lockedTo.version)!.name}</b> : <>a deck with <b>{data.versions[lockedTo.version]!.name}</b></>}. <button type="button" className="link small" onClick={() => lock(null)}>Unlock</button></p>}
      {error && <p className="error">{error}</p>}
      {body}
      {data.excluded.length > 0 && (
        <section className="tc-excluded">
          <h3>Excluded decks</h3>
          {data.decks.filter((d) => data.excluded.includes(d.version)).map((d) => (
            <div key={d.version}><Link href={`/decks/${d.id}`} target="_blank">{d.name}</Link> <button type="button" className="link small" disabled={busy} title="Ask about it again, and bring its comparisons back" onClick={() => exclude(d, false)}>Include again</button></div>
          ))}
        </section>
      )}
    </div>
    <Scores data={data} solved={solved} locked={lockedTo} lock={lock} />
    </div>
  );
}

/** Highest `points` in the main deck and sideboard together first, then by mana cost; each card shows only those for where it is. `shared`: whether the deck it is compared with has the card in the same place too, which greys it out, except for the number of copies if that differs. */
function DeckCards({ deck, data, points, shared }: { deck: TraitDeck; data: TraitData; points: (version: number, side: boolean) => number; shared?: (version: number, side: boolean) => "equal" | "differs" | null }) {
  const value = (cost: string) => [...cost.split("//")[0]!.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+/.test(m[1]!) ? Number.parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);
  const both = (id: number) => points(id, false) + points(id, true);
  const sorted = (cards: TraitDeck["cards"], side: boolean) => cards.map(([id, count]) => ({ id, count, side, v: data.versions[id]! }))
    .sort((a, b) => Number(a.v.land) - Number(b.v.land) || both(b.id) - both(a.id) || value(a.v.cost) - value(b.v.cost) || a.v.name.localeCompare(b.v.name));
  const rows = sorted(deck.cards, false);
  return (
    <HoverArea className="tc-cards">
      {[rows.filter((r) => !r.v.land), rows.filter((r) => r.v.land), sorted(deck.side, true)].map((list, i) => list.length > 0 && (
        <div key={i}>
          <div className="cat">{["Spells", "Lands", "Sideboard"][i]} ({list.reduce((n, r) => n + r.count, 0)})</div>
          {list.map((r) => (
            <div key={r.id} className={shared?.(r.id, r.side) ? `line shared ${shared(r.id, r.side)}` : "line"} data-name={r.v.name} data-pic={r.v.pic ?? ""} data-pic2={r.v.pic2 ?? undefined}>
              <span className="n">{r.count}</span><span className="name">{r.v.name}</span><Mana cost={r.v.cost} /><b className="pts">{points(r.id, r.side) || ""}</b>
            </div>
          ))}
        </div>
      ))}
    </HoverArea>
  );
}

function LockButton({ name, what, on, set }: { name: string; what: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <button type="button" className="tc-lock" aria-pressed={on} aria-label={`Lock ${name}`} title={on ? `Stop including ${what} in every comparison` : `Include ${what} in every comparison`} onClick={() => set(!on)}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d={on ? "M5 7V5a3 3 0 0 1 6 0v2" : "M5 7V4.5a3 3 0 0 1 5.8-1"} /></svg>
    </button>
  );
}

const pct = (x: number) => Math.round(100 * x);

/** The present scores of decks or cards for one trait, beside the comparisons. */
function Scores({ data, solved, locked, lock }: { data: TraitData; solved: { model: Model; solution: Solution } | null; locked: Lock | null; lock: (to: Lock | null) => void }) {
  const [trait, setTrait] = useState(0);
  const [kind, setKind] = useState<"decks" | "cards">("decks");
  const [hideOld, setHideOld] = useState(true);
  useEffect(() => {
    try {
      const i = traitIndex(localStorage.getItem("traits.scores") ?? "");
      if (i >= 0) setTrait(i);
      if (localStorage.getItem("traits.kind") === "cards") setKind("cards");
    } catch { /* storage is off */ }
  }, []);
  const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage is off */ } };
  const head = (
    <div className="tc-top">
      {(["decks", "cards"] as const).map((k) => <button key={k} type="button" className={k === kind ? "secondary active" : "secondary"} aria-pressed={k === kind} onClick={() => { setKind(k); keep("traits.kind", k); }}>{k === "decks" ? "Decks" : "Cards"}</button>)}
      <select aria-label="Trait to show scores for" value={TRAITS[trait]!.id} onChange={(e) => { setTrait(traitIndex(e.target.value)); keep("traits.scores", e.target.value); }}>
        {TRAITS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </div>
  );
  if (!solved) return <aside className="tc-scores">{head}<p className="muted">Working out the scores…</p></aside>;
  const { model, solution: s } = solved;
  const decks = data.decks.map((d, i) => ({ d, x: i < s.raw[trait]!.length ? scaled(s.raw[trait]![i]!, s.top[trait]!) : 0 })).filter((r) => r.d.pool && !data.excluded.includes(r.d.version) && pct(r.x) > 0).sort((a, b) => b.x - a.x);
  // One row per scoring card, shown as its newest version.
  const shown = new Map<number, number>();
  for (const [id, g] of model.groups) if (!shown.has(g) || data.versions[id]!.no > data.versions[shown.get(g)!]!.no) shown.set(g, id);
  const current = currentGroups(data, model.groups);
  const scores = cardScores(model, s, trait);
  const scoring = [...shown].map(([g, id]) => ({ id, old: !current.has(g), x: scores[scoringCard(model, id, false)]!, side: scores[scoringCard(model, id, true)]! })).filter((c) => pct(c.x) > 0 || pct(c.side) > 0).sort((a, b) => b.x + b.side - a.x - a.side);
  const cards = hideOld ? scoring.filter((c) => !c.old) : scoring;
  const hidden = scoring.length - cards.length;
  return (
    <aside className="tc-scores">
      {head}
      {kind === "decks" ? (
        <div className="tc-list tc-lines">
          {decks.map(({ d, x }) => <div key={d.version} className="tc-row">
            <LockButton name={d.name} what="this deck" on={locked?.kind === "deck" && locked.version === d.version} set={(on) => lock(on ? { kind: "deck", version: d.version } : null)} />
            <b>{pct(x)}</b><Link href={`/decks/${d.id}`} target="_blank">{d.name}</Link>
          </div>)}
          {!decks.length && <p className="muted small">None yet.</p>}
        </div>
      ) : (
        <>
          <label className="tc-old small"><input type="checkbox" checked={hideOld} onChange={(e) => setHideOld(e.target.checked)} /> Hide old cards{hidden > 0 && <span className="muted"> ({hidden} hidden)</span>}</label>
          <HoverArea className="tc-list tc-lines">
            {cards.map(({ id, x, side, old }) => <div key={id} className="tc-row" data-name={data.versions[id]!.name} data-pic={data.versions[id]!.pic ?? ""}>
              <LockButton name={data.versions[id]!.name} what="a deck with this card" on={locked?.kind === "card" && model.groups.get(locked.version) === model.groups.get(id)} set={(on) => lock(on ? { kind: "card", version: id } : null)} />
              <b>{pct(x)}</b><span className="tc-side" title="In the sideboard">({pct(side)})</span><span>{data.versions[id]!.name}{old && " (old)"}</span>
            </div>)}
            {!cards.length && <p className="muted small">None yet.</p>}
          </HoverArea>
        </>
      )}
      <p className="muted small">Everything not listed is at 0.</p>
    </aside>
  );
}
