"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { lowerPlace } from "@/lib/deck-art";

interface Item { name: string; tier: number; pic: string | null }
interface Found { name: string; pic: string | null }
interface Drag { name: string; pic: string | null }

/** The Keystone tiers: the cards above tier 1 (move within a tier, raise, lower, drag between tiers), and tier 1 through search and paging. Every change saves at once. */
export function KeystoneEditor({ initial }: { initial: Item[] }) {
  const [items, setItems] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [found, setFound] = useState<{ total: number; pageSize: number; cards: Found[] }>({ total: 0, pageSize: 24, cards: [] });

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/keystone-cards/search?q=${encodeURIComponent(q)}&page=${page}`);
    if (res.ok) setFound((await res.json()) as typeof found);
  }, [q, page]);
  useEffect(() => { const t = setTimeout(() => void load(), 200); return () => clearTimeout(t); }, [load]);

  async function move(name: string, tier: number, index?: number) {
    setBusy(true); setError("");
    const res = await fetch("/api/admin/keystone-cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "move", name, tier, index }) });
    const j = (await res.json().catch(() => ({}))) as { error?: string; list?: Item[] };
    setBusy(false);
    if (!res.ok || !j.list) { setError(j.error ?? "Couldn't save."); return; }
    setItems(j.list);
    void load();
  }

  const top = items.length ? items[0]!.tier : 1;
  const tiers = [...new Set(items.map((i) => i.tier))];
  const shown = [top + 1, ...tiers];
  const inTier = (t: number) => items.filter((i) => i.tier === t);
  const drop = (e: React.DragEvent, tier: number, index?: number) => {
    e.preventDefault(); e.stopPropagation(); setOver(null);
    const d = drag.current; drag.current = null;
    if (!d) return;
    let at = index;
    // Dropping further down the same tier: the card's own place goes first
    const cur = inTier(tier).findIndex((i) => i.name === d.name);
    if (at !== undefined && cur >= 0 && cur < at) at--;
    void move(d.name, tier, at);
  };
  const grab = (it: Drag) => (e: React.DragEvent) => { drag.current = it; e.dataTransfer.setData("text/plain", it.name); };
  const pic = (p: string | null) => (p ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p} alt="" width={56} height={78} /> : <span className="nopic" style={{ width: 56, height: 78 }} />);

  return (
    <>
      {error && <p className="error small">{error}</p>}
      {shown.map((t) => {
        const list = inTier(t);
        const fresh = t === top + 1;
        return (
          <section key={t} className={`keystone-tier${over === `t${t}` ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(`t${t}`); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(e, t)}>
            <h2>Tier {t}{fresh && <span className="muted small"> (new top tier: drop a card here)</span>}</h2>
            <ol className="keystone-list">
              {list.map((it, i) => (
                <li key={it.name} draggable onDragStart={grab(it)} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(it.name); }} onDrop={(e) => drop(e, t, i)} className={over === it.name ? "over" : undefined}>
                  <span className="grip" aria-hidden="true">⠿</span>
                  <span className="rank">{i + 1}</span>
                  {pic(it.pic)}
                  <span className="nm">{it.name}</span>
                  <button type="button" className="secondary" disabled={busy || i === 0} onClick={() => void move(it.name, t, i - 1)} aria-label={`Move ${it.name} up`}>↑</button>
                  <button type="button" className="secondary" disabled={busy || i === list.length - 1} onClick={() => void move(it.name, t, i + 1)} aria-label={`Move ${it.name} down`}>↓</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => void move(it.name, t + 1)} aria-label={`Raise ${it.name} a tier`}>Tier ▲</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => void move(it.name, lowerPlace(t).tier, lowerPlace(t).index)} aria-label={`Lower ${it.name} a tier`}>Tier ▼</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => void move(it.name, 1)}>Back to bottom tier</button>
                </li>
              ))}
              {list.length === 0 && <li className="empty muted">Empty</li>}
            </ol>
          </section>
        );
      })}
      <section className={`keystone-tier${over === "t1" ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver("t1"); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(e, 1)}>
        <h2>Tier 1 <span className="muted small">(every other card: {found.total} match)</span></h2>
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search by name" aria-label="Search tier 1" style={{ maxWidth: 320, marginBottom: 10 }} autoComplete="off" />
        <ol className="keystone-list">
          {found.cards.map((c) => (
            <li key={c.name} draggable onDragStart={grab(c)}>
              <span className="grip" aria-hidden="true">⠿</span>
              {pic(c.pic)}
              <span className="nm">{c.name}</span>
              <button type="button" className="secondary" disabled={busy} onClick={() => void move(c.name, 2)} aria-label={`Raise ${c.name} to tier 2`}>Tier ▲</button>
            </li>
          ))}
        </ol>
        <p className="small">
          <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>← Previous</button>{" "}
          Page {page + 1} of {Math.max(1, Math.ceil(found.total / found.pageSize))}{" "}
          <button type="button" className="secondary" disabled={(page + 1) * found.pageSize >= found.total} onClick={() => setPage(page + 1)}>Next →</button>
        </p>
      </section>
    </>
  );
}
