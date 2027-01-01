"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface Choice { name: string; n: number; tier?: number; pic: string | null }

/** Admins only: pick one of the deck's main-deck cards to be its keystone card. The server raises it by the smallest step that does it; no confirm step. */
export function KeystoneButton({ deckId, current, cards }: { deckId: string; current: string | null; cards: Choice[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function pick(name: string) {
    setBusy(true); setError("");
    const res = await fetch("/api/admin/keystone-cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "raise", deckId, name }) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!res.ok) { setError(j.error ?? "Couldn't save."); return; }
    setOpen(false);
    router.refresh();
  }
  return (
    <>
      <button type="button" className="secondary" onClick={() => setOpen(!open)} aria-expanded={open}>Change keystone card</button>
      {open && (
        <div className="keystone-pick" role="dialog" aria-label="Keystone card">
          <p className="small muted">Keystone card now: <b>{current ?? "none"}</b>. Click a card to make it this deck&apos;s keystone card. Clicking the current one raises it to tier 2 if it is in the bottom tier.</p>
          {error && <p className="error small">{error}</p>}
          <ul>
            {cards.map((c) => (
              <li key={c.name}>
                <button type="button" className="secondary" disabled={busy} onClick={() => void pick(c.name)}>
                  {c.pic ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={c.pic} alt="" width={40} height={56} /> : <span className="nopic" style={{ width: 40, height: 56 }} />}
                  <span>{c.n}× {c.name}{c.name === current ? " ✓" : ""} <span className="muted small">· tier {c.tier ?? 1}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
