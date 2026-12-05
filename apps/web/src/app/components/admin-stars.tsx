"use client";
import { useState } from "react";

export function StarsForm() {
  const [deck, setDeck] = useState("");
  const [stars, setStars] = useState("3");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setMsg(""); setError("");
    const res = await fetch("/api/admin/deck-stars", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deck, stars: Number(stars) }) });
    setBusy(false);
    const j = (await res.json().catch(() => ({}))) as { error?: string; name?: string };
    if (!res.ok) { setError(j.error ?? "Couldn't save."); return; }
    setMsg(`${j.name} now has ${stars} ${stars === "1" ? "star" : "stars"}.`); setDeck("");
  }
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <input value={deck} onChange={(e) => setDeck(e.target.value)} placeholder="Deck link or id" aria-label="Deck link or id" style={{ minWidth: 260 }} />
      <select value={stars} onChange={(e) => setStars(e.target.value)} aria-label="Stars">
        {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {n === 1 ? "star" : "stars"}</option>)}
      </select>
      <button disabled={busy || !deck} onClick={() => void save()}>Set stars</button>
      {msg && <span className="small">{msg}</span>}
      {error && <span className="error small">{error}</span>}
    </span>
  );
}
