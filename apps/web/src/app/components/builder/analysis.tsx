"use client";
import { useEffect, useMemo, useState } from "react";
import type { SiteCard } from "@tbld/cards";
import { deckCharts } from "@/lib/deck-charts";
import { deckTraits, TRAITS, type TraitScores } from "@/lib/traits/list";
import "./analysis.css";

export interface Slice {
  label: string;
  value: number;
  color: string;
}

const COLOR_SLICES = [["White", "W"], ["Blue", "U"], ["Black", "B"], ["Red", "R"], ["Green", "G"]] as const;
const colorSlices = (values: number[]): Slice[] => COLOR_SLICES.map(([label, c], i) => ({ label, value: values[i]!, color: `var(--m-${c})` }));

export function Pie({ title, slices, empty }: { title: string; slices: Slice[]; empty: string }) {
  const shown = slices.filter((s) => s.value > 0);
  const total = shown.reduce((n, s) => n + s.value, 0);
  let at = 0;
  return (
    <section className="an-chart">
      <h3>{title}</h3>
      {total === 0 ? <p className="muted small">{empty}</p> : (
        <div className="an-pie">
          <svg viewBox="-50 -50 100 100" role="img" aria-label={`${title}: ${shown.map((s) => `${s.label} ${Math.round((100 * s.value) / total)}%`).join(", ")}`}>
            {shown.map((s) => {
              const from = at;
              at += s.value / total;
              const p = (t: number) => `${48 * Math.sin(2 * Math.PI * t)} ${-48 * Math.cos(2 * Math.PI * t)}`;
              return shown.length === 1
                ? <circle key={s.label} r={48} fill={s.color} />
                : <path key={s.label} d={`M0 0L${p(from)}A48 48 0 ${at - from > 0.5 ? 1 : 0} 1 ${p(at)}Z`} fill={s.color} />;
            })}
          </svg>
          <ul>
            {shown.map((s) => (
              <li key={s.label}><i style={{ background: s.color }} />{s.label}<b>{Math.round((100 * s.value) / total)}%</b></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export interface AnalysisEntry { card: SiteCard; count: number; version?: number | null }

/** `entries` is the main deck. The sideboard counts only for the traits. */
export function Analysis({ entries, side, backCosts }: { entries: AnalysisEntry[]; side: AnalysisEntry[]; backCosts: Record<string, string> }) {
  const c = useMemo(() => deckCharts(entries, backCosts), [entries, backCosts]);
  const [scores, setScores] = useState<TraitScores | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/trait-scores").then((r) => (r.ok ? r.json() : null)).then((s) => { if (live && s) setScores(s); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const traits = useMemo(() => {
    const x = scores && deckTraits(scores, [entries, side].flatMap((list, i) => list.map((e) => ({ name: e.card.name, count: e.count, version: e.version, side: i === 1 }))));
    return x && TRAITS.map((t, i) => ({ ...t, value: x[i]!, shown: Math.round(100 * x[i]!) }));
  }, [scores, entries, side]);
  const top = Math.max(1, ...c.curve.map((b) => b.count));
  return (
    <div className="analysis">
      <div className="an-charts">
        <section className="an-chart">
          <h3>Card costs</h3>
          {c.curve.length === 0 ? <p className="muted small">No cards with a cost.</p> : (
            <div className="an-bars">
              {c.curve.map((b) => (
                <div key={b.cost} title={`Cost ${b.cost}: ${b.count}`}>
                  <span>{b.count || ""}</span>
                  <i style={{ height: `${(90 * b.count) / top}px` }} />
                  <b>{b.cost}</b>
                </div>
              ))}
            </div>
          )}
        </section>
        <Pie title="Colors in mana costs" slices={colorSlices(c.symbols)} empty="No colored mana costs." />
        <Pie title="Colors of lands" slices={colorSlices(c.lands)} empty="No colored lands." />
        {traits && <Pie title="Traits" slices={traits.flatMap((t) => (t.color ? [{ label: t.name, value: t.value, color: t.color }] : []))} empty="No trait scores yet." />}
      </div>
      {traits && (
        <section className="an-traits">
          <h3>Trait scores</h3>
          {[...traits].sort((a, b) => b.value - a.value).map((t) => <div key={t.id}><span>{t.name}</span><b>{t.shown}</b></div>)}
        </section>
      )}
    </div>
  );
}
