"use client";
import { useRef, useState } from "react";

interface Item { name: string; pic: string | null }

/** The ordered Keystone Cards list: add with autocomplete, remove, reorder by dragging or the arrows. Every change saves at once. */
export function KeystoneEditor({ initial, names }: { initial: Item[]; names: string[] }) {
  const [items, setItems] = useState(initial);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  async function send(payload: Record<string, unknown>, optimistic?: Item[]) {
    const before = items;
    if (optimistic) setItems(optimistic);
    setBusy(true); setError("");
    const res = await fetch("/api/admin/keystone-cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    setBusy(false);
    const j = (await res.json().catch(() => ({}))) as { error?: string; list?: string[] };
    if (!res.ok || !j.list) { setItems(before); setError(j.error ?? "Couldn't save."); return false; }
    const pics = new Map([...before, ...(optimistic ?? [])].map((i) => [i.name, i.pic]));
    setItems(j.list.map((n) => ({ name: n, pic: pics.get(n) ?? null })));
    return true;
  }
  const reorder = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    const next = [...items];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m!);
    void send({ action: "order", order: next.map((i) => i.name) }, next);
  };
  async function add() {
    const n = name.trim();
    if (!n) return;
    const ok = await send({ action: "add", name: n });
    if (ok) {
      setName("");
      // The picture comes with the next page load; fetch it now from the card page's art
      const res = await fetch(`/api/admin/keystone-cards/pic?name=${encodeURIComponent(n)}`).catch(() => null);
      const j = res && res.ok ? ((await res.json()) as { name: string; pic: string | null }) : null;
      if (j) setItems((cur) => cur.map((i) => (i.name === j.name ? { ...i, pic: j.pic } : i)));
    }
  }
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); void add(); }} style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0" }}>
        <input list="keystone-names" value={name} onChange={(e) => setName(e.target.value)} placeholder="Card name" aria-label="Card name" style={{ maxWidth: 320 }} autoComplete="off" />
        <datalist id="keystone-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
        <button type="submit" disabled={busy || !name.trim()}>Add</button>
        {error && <span className="error small">{error}</span>}
      </form>
      {items.length === 0 && <p className="muted">No keystone cards yet.</p>}
      <ol className="keystone-list">
        {items.map((it, i) => (
          <li key={it.name} draggable onDragStart={() => { drag.current = i; }} onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); if (drag.current !== null) reorder(drag.current, i); drag.current = null; }} className={over === i ? "over" : undefined}>
            <span className="grip" aria-hidden="true">⠿</span>
            <span className="rank">{i + 1}</span>
            {it.pic ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={it.pic} alt="" width={56} height={78} /> : <span className="nopic" style={{ width: 56, height: 78 }} />}
            <span className="nm">{it.name}</span>
            <button type="button" className="secondary" disabled={busy || i === 0} onClick={() => reorder(i, i - 1)} aria-label={`Move ${it.name} up`}>↑</button>
            <button type="button" className="secondary" disabled={busy || i === items.length - 1} onClick={() => reorder(i, i + 1)} aria-label={`Move ${it.name} down`}>↓</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => void send({ action: "remove", name: it.name }, items.filter((x) => x.name !== it.name))}>Remove</button>
          </li>
        ))}
      </ol>
    </>
  );
}
