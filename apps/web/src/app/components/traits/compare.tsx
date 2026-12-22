"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Question } from "@/lib/traits/chooser";
import { questionKey } from "@/lib/traits/chooser";
import { TRAITS, WEIGHTS } from "@/lib/traits/list";
import { activePicks, answersKey, buildModel, currentGroups, toResult, traitIndex, versionQuestion, type Model, type Side, type TraitData, type TraitDeck } from "@/lib/traits/model";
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

export function TraitCompare({ start }: { start: TraitData }) {
  const [data, setData] = useState(start);
  const [view, setView] = useState<"compare" | "scores">("compare");
  const [queue, setQueue] = useState<Question[]>([]);
  const [none, setNone] = useState(false);
  /** Index of the one trait to ask about; null for all of them. */
  const [only, setOnly] = useState<number | null>(null);
  const [hideOld, setHideOld] = useState(true);
  const [solved, setSolved] = useState<{ model: Model; solution: Solution } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Version answers and skips on this visit since the last comparison, which Undo takes back first, latest first. */
  const [recent, setRecent] = useState<("link" | "skip")[]>([]);
  const model = useMemo(() => buildModel(data), [data]);
  const worker = useRef<Worker | null>(null);
  const run = useRef(0);
  const sent = useRef<{ data: TraitData; model: Model } | null>(null);
  const acting = useRef(false);
  const queueRef = useRef<Question[]>([]);
  queueRef.current = queue;

  useEffect(() => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.run !== run.current || !sent.current) return;
      if ("solution" in m) {
        const { data: d, model: mod } = sent.current;
        setSolved({ model: mod, solution: m.solution });
        post<{ saved: boolean }>({ op: "result", key: answersKey(d), result: toResult(d, mod, m.solution) }).then((r) => {
          // A newer answer from this tab saves its own scores; otherwise another tab changed something.
          if (!r.saved && m.run === run.current && !acting.current) setError("Your answers changed in another tab. Reload this page.");
        }).catch((err: Error) => setError(err.message));
      } else if (m.question) {
        const q = m.question;
        setQueue((old) => (old.some((x) => questionKey(x) === questionKey(q)) ? old : [...old, q]));
      } else setNone(true);
    };
    w.onerror = () => setError("The score calculation stopped. Reload the page.");
    return () => w.terminate();
  }, []);

  const choose = useCallback((trait: number | null) => {
    queueRef.current = queueRef.current.filter((q) => trait === null || (q.a.trait === trait && q.b.trait === trait));
    setQueue(queueRef.current);
    setOnly(trait);
    try { localStorage.setItem("traits.only", trait === null ? "" : TRAITS[trait]!.id); } catch { /* storage is off */ }
  }, []);
  useEffect(() => {
    try {
      const i = traitIndex(localStorage.getItem("traits.only") ?? "");
      if (i >= 0) choose(i);
    } catch { /* storage is off */ }
  }, [choose]);

  useEffect(() => {
    const { groups: _, ...rest } = model;
    const asked = model.picks.map((p) => questionKey({ a: p.hi, b: p.lo }));
    const place = (s: Side) => ({ trait: traitIndex(s.trait), deck: data.decks.findIndex((d) => d.version === s.deck) });
    const skipped = data.skips.map((s) => questionKey({ a: place(s.a), b: place(s.b) }));
    const waiting = queueRef.current.map(questionKey);
    sent.current = { data, model };
    run.current++;
    setNone(false);
    worker.current?.postMessage({ run: run.current, model: rest, skip: [...asked, ...skipped, ...waiting], want: Math.max(0, 3 - waiting.length), only } satisfies ToWorker);
  }, [data, model, only]);

  const act = useCallback(async (fn: () => Promise<void>) => {
    acting.current = true;
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { acting.current = false; setBusy(false); }
  }, []);

  const picks = activePicks(data);
  const question = queue[0];
  const versions = versionQuestion(data);
  const side = (s: Question["a"]): Side => ({ trait: TRAITS[s.trait]!.id, deck: data.decks[s.deck]!.version });
  const next = () => {
    queueRef.current = queueRef.current.slice(1);
    setQueue(queueRef.current);
    window.scrollTo({ top: 0 });
  };
  /** Puts a question back in front, after its answer or skip was taken back. */
  const askAgain = (a: Side, b: Side) => {
    const place = (s: Side) => ({ trait: traitIndex(s.trait), deck: data.decks.findIndex((d) => d.version === s.deck) });
    const q = { a: place(a), b: place(b) };
    queueRef.current = [q, ...queueRef.current.filter((x) => questionKey(x) !== questionKey(q))];
    setQueue(queueRef.current);
  };
  const answer = (hi: Question["a"], lo: Question["a"], weight: number) => act(async () => {
    const pick = { weight, hi: side(hi), lo: side(lo) };
    const { id } = await post<{ id: number }>({ op: "pick", ...pick });
    next();
    setRecent([]);
    setData((d) => ({ ...d, picks: [...d.picks, { id, ...pick }] }));
  });
  const skip = () => act(async () => {
    const pair = { a: side(question!.a), b: side(question!.b) };
    const { id } = await post<{ id: number }>({ op: "skip", ...pair });
    next();
    setRecent([...recent, "skip"]);
    setData((d) => ({ ...d, skips: [...d.skips, { id, ...pair }] }));
  });
  const undo = () => act(async () => {
    if (recent.at(-1) === "skip") {
      const s = data.skips.at(-1)!;
      await post({ op: "unskip", id: s.id });
      setRecent(recent.slice(0, -1));
      askAgain(s.a, s.b);
      setData((d) => ({ ...d, skips: d.skips.filter((x) => x.id !== s.id) }));
      return;
    }
    if (recent.length) {
      const l = data.links.at(-1)!;
      await post({ op: "unlink", a: l.a, b: l.b });
      setRecent(recent.slice(0, -1));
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
    setRecent([...recent, "link"]);
    setData((d) => ({ ...d, links: [...d.links, { ...versions!, same }] }));
  });

  const exclude = (deck: TraitDeck, excluded: boolean) => act(async () => {
    await post({ op: "exclude", deck: deck.version, excluded });
    if (excluded) {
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

  const skipButton = <div className="tc-skip"><button type="button" className="secondary" disabled={busy} title="Don't answer, and never ask this comparison again" onClick={skip}>Skip</button></div>;

  let body;
  if (view === "scores") body = <Scores data={data} solved={solved} hideOld={hideOld} setHideOld={setHideOld} />;
  else if (versions) {
    const [a, b] = [data.versions[versions.a]!, data.versions[versions.b]!];
    body = (
      <>
        <h2 className="tc-ask">Should these two versions of {b.name} count as the same card for scoring?</h2>
        <div className="tc-versions">
          {[a, b].map((v) => (
            <figure key={v.no}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {v.pic ? <img src={v.pic} alt={v.name} /> : <div className="nopic">{v.name}</div>}
              <figcaption className="muted small">From {v.from}</figcaption>
            </figure>
          ))}
        </div>
        <div className="tc-buttons">
          <button type="button" disabled={busy} onClick={() => link(true)}>Same card</button>
          <button type="button" disabled={busy} onClick={() => link(false)}>Different cards</button>
        </div>
      </>
    );
  } else if (!question) body = <p className="muted">{none ? only === null ? "There are no more questions to ask." : `There are no more ${TRAITS[only]!.name} questions to ask.` : "Choosing a question…"}</p>;
  else if (question.a.trait === question.b.trait) {
    const t = TRAITS[question.a.trait]!;
    body = (
      <>
        <h2 className="tc-ask">Which is more {t.name}?</h2>
        <div className="tc-pair">
          {[[question.a, question.b], [question.b, question.a]].map(([me, other]) => {
            const d = data.decks[me!.deck]!;
            return (
              <section key={d.version}>
                <h3><Link href={`/decks/${d.id}`} target="_blank">{d.name}</Link></h3>
                {buttons(d.name, me!, other!, me === question.b)}
                {excludeButton(d)}
                <DeckCards deck={d} data={data} />
              </section>
            );
          })}
          {skipButton}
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
          {skipButton}
        </div>
        {excludeButton(d)}
        <DeckCards deck={d} data={data} />
      </>
    );
  }

  return (
    <div className="tc">
      <div className="tc-top">
        <button type="button" className={view === "compare" ? "secondary active" : "secondary"} onClick={() => setView("compare")}>Compare</button>
        <button type="button" className={view === "scores" ? "secondary active" : "secondary"} onClick={() => setView("scores")}>Scores</button>
        {view === "compare" && (
          <select aria-label="Trait to compare" value={only === null ? "" : TRAITS[only]!.id} onChange={(e) => choose(e.target.value ? traitIndex(e.target.value) : null)}>
            <option value="">All traits</option>
            {TRAITS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        <span className="muted small">{picks.length} {picks.length === 1 ? "comparison" : "comparisons"}{solved?.solution.conflict ? " · some conflict, so weights decide" : ""}</span>
        <button type="button" className="link" disabled={busy || (!picks.length && !recent.length)} onClick={undo}>Undo last</button>
      </div>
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
  );
}

function DeckCards({ deck, data }: { deck: TraitDeck; data: TraitData }) {
  const value = (cost: string) => [...cost.split("//")[0]!.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+/.test(m[1]!) ? Number.parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);
  const rows = deck.cards.map(([id, count]) => ({ id, count, v: data.versions[id]! }))
    .sort((a, b) => Number(a.v.land) - Number(b.v.land) || value(a.v.cost) - value(b.v.cost) || a.v.name.localeCompare(b.v.name));
  return (
    <HoverArea className="tc-cards">
      {[rows.filter((r) => !r.v.land), rows.filter((r) => r.v.land)].map((list, i) => list.length > 0 && (
        <div key={i}>
          <div className="cat">{i ? "Lands" : "Spells"} ({list.reduce((n, r) => n + r.count, 0)})</div>
          {list.map((r) => (
            <div key={r.id} className="line" data-name={r.v.name} data-pic={r.v.pic ?? ""} data-pic2={r.v.pic2 ?? undefined}>
              <span className="n">{r.count}</span><span className="name">{r.v.name}</span><Mana cost={r.v.cost} />
            </div>
          ))}
        </div>
      ))}
    </HoverArea>
  );
}

const pct = (x: number) => Math.round(100 * x);

function Scores({ data, solved, hideOld, setHideOld }: { data: TraitData; solved: { model: Model; solution: Solution } | null; hideOld: boolean; setHideOld: (v: boolean) => void }) {
  const [trait, setTrait] = useState(0);
  if (!solved) return <p className="muted">Working out the scores…</p>;
  const { model, solution: s } = solved;
  const decks = data.decks.map((d, i) => ({ d, x: i < s.raw[trait]!.length ? scaled(s.raw[trait]![i]!, s.top[trait]!) : 0 })).filter((r) => r.d.pool && !data.excluded.includes(r.d.version) && pct(r.x) > 0).sort((a, b) => b.x - a.x);
  // One row per scoring card, shown as its newest version. The strongest card is 100, measured per copy.
  const shown = new Map<number, number>();
  for (const [id, g] of model.groups) if (!shown.has(g) || data.versions[id]!.no > data.versions[shown.get(g)!]!.no) shown.set(g, id);
  const current = currentGroups(data, model.groups);
  const per = [...shown].map(([g, id]) => ({ id, old: !current.has(g), x: s.weights[trait]![g]! / model.scale[g]! }));
  const most = Math.max(0, ...per.map((c) => c.x));
  const scoring = per.map((c) => ({ ...c, x: scaled(c.x, most) })).filter((c) => pct(c.x) > 0).sort((a, b) => b.x - a.x);
  const cards = hideOld ? scoring.filter((c) => !c.old) : scoring;
  const hidden = scoring.length - cards.length;
  return (
    <>
      <div className="tc-top">
        {TRAITS.map((t, i) => <button key={t.id} type="button" className={i === trait ? "secondary active" : "secondary"} onClick={() => setTrait(i)}>{t.name}</button>)}
      </div>
      <p className="muted small">Everything not listed is at 0.</p>
      <div className="tc-pair">
        <section>
          <h3>Decks</h3>
          {decks.map(({ d, x }) => <div key={d.version} className="tc-row"><b>{pct(x)}</b><Link href={`/decks/${d.id}`} target="_blank">{d.name}</Link></div>)}
          {!decks.length && <p className="muted small">None yet.</p>}
        </section>
        <HoverArea>
          <h3>Cards</h3>
          <label className="tc-old small"><input type="checkbox" checked={hideOld} onChange={(e) => setHideOld(e.target.checked)} /> Hide old cards{hidden > 0 && <span className="muted"> ({hidden} hidden)</span>}</label>
          {cards.map(({ id, x, old }) => <div key={id} className="tc-row" data-name={data.versions[id]!.name} data-pic={data.versions[id]!.pic ?? ""}><b>{pct(x)}</b><span>{data.versions[id]!.name}{old && " (old)"}</span></div>)}
          {!cards.length && <p className="muted small">None yet.</p>}
        </HoverArea>
      </div>
    </>
  );
}
