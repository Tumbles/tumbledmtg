"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

interface Running {
  id: string;
  decks: { seat: number; id: string; name: string }[];
  games: number;
  wins: [number, number];
}

/** Start and stop TumbleBot playing itself for spectating (lib/bot-loop.ts). */
export function BotLoopPanel({ running, choices, endedForUpdate }: { running: Running | null; choices: { id: string; name: string }[]; endedForUpdate: boolean }) {
  const router = useRouter();
  const [pick, setPick] = useState(["", ""]);
  const [other, setOther] = useState(["", ""]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // While it runs, the game count follows
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [running, router]);

  async function send(payload: Record<string, unknown>) {
    setBusy(true); setError("");
    const res = await fetch("/api/admin/bot-loop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    setBusy(false);
    if (!res.ok) { setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't do that."); return; }
    router.refresh();
  }
  const ref = (i: number) => (pick[i] === "other" ? other[i]! : pick[i]!);
  const side = (i: number) => (
    <label key={i} style={{ display: "grid", gap: 4 }}>
      <span className="muted small">{i ? "TumbleBot 2 plays" : "TumbleBot (player in seat 1) plays"}</span>
      <select value={pick[i]} onChange={(e) => setPick(pick.map((p, k) => (k === i ? e.target.value : p)))}>
        <option value="">A random deck from TumbleBot's Choice list</option>
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        <option value="other">Another public deck (paste its link)…</option>
      </select>
      {pick[i] === "other" && <input value={other[i]} onChange={(e) => setOther(other.map((p, k) => (k === i ? e.target.value : p)))} placeholder="Deck link or id" aria-label="Deck link or id" />}
    </label>
  );

  if (running) {
    return (
      <div>
        <p>
          <strong>{running.decks.map((d) => d.name).join(" vs ")}</strong> · {running.games} {running.games === 1 ? "game" : "games"} played
          {running.games > 0 && <> · seat 1 {running.wins[0]}, seat 2 {running.wins[1]}</>}
        </p>
        <p style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <a className="button" href={`/matches/${running.id}/watch`}>Watch</a>
          <button disabled={busy} onClick={() => void send({ stop: true })}>Stop</button>
          {error && <span className="error small">{error}</span>}
        </p>
      </div>
    );
  }
  return (
    <div>
      {endedForUpdate && <p className="muted small">The last run stopped for a game server update. Start it again when you like.</p>}
      <div style={{ display: "grid", gap: 10, maxWidth: 460 }}>
        {side(0)}
        {side(1)}
        <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button disabled={busy || (pick[0] === "other" && !other[0]) || (pick[1] === "other" && !other[1])} onClick={() => void send({ deck1: ref(0), deck2: ref(1) })}>Start</button>
          {error && <span className="error small">{error}</span>}
        </span>
      </div>
    </div>
  );
}
