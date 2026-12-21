"use client";
import { useState } from "react";
import { useTournamentAction } from "./tournament-buttons";

/** Cancel a tournament. */
export function CancelTournament({ id }: { id: string }) {
  const { run, error, busy } = useTournamentAction(id);
  return (
    <>
      <button className="secondary" disabled={busy} onClick={() => { if (confirm("Cancel this tournament?")) void run("cancel"); }}>Cancel tournament</button>
      {error && <span className="error small"> {error}</span>}
    </>
  );
}

export function RemovePlayer({ id, playerId, name }: { id: string; playerId: number; name: string }) {
  const { run, busy } = useTournamentAction(id);
  return <button className="link small" disabled={busy} onClick={() => { if (confirm(`Remove ${name}?`)) void run("remove", { playerId }); }}>Remove</button>;
}

/** Enter or correct a match result: who won, and 2–0 or 2–1 (3–0 to 3–2 in a best of 5). */
export function SetResult({ id, matchId, bestOf, a, b }: { id: string; matchId: string; bestOf: number; a: { userId: string; name: string }; b: { userId: string; name: string } }) {
  const { run, error, busy } = useTournamentAction(id);
  const [open, setOpen] = useState(false);
  const [winner, setWinner] = useState(a.userId);
  const [score, setScore] = useState(bestOf === 5 ? "3-0" : "2-0");
  if (!open) return <button className="link small" onClick={() => setOpen(true)}>Set result</button>;
  return (
    <span className="set-result">
      <select value={winner} onChange={(e) => setWinner(e.target.value)} aria-label="Winner">
        <option value={a.userId}>{a.name}</option><option value={b.userId}>{b.name}</option>
      </select>
      <select value={score} onChange={(e) => setScore(e.target.value)} aria-label="Games">
        {(bestOf === 5 ? ["3-0", "3-1", "3-2"] : ["2-0", "2-1"]).map((s) => <option key={s}>{s}</option>)}
      </select>
      <button disabled={busy} onClick={() => { const [w, l] = score.split("-").map(Number); void run("result", { matchId, winnerId: winner, winnerGames: w, loserGames: l }).then((ok) => ok && setOpen(false)); }}>Save</button>
      <button className="secondary" onClick={() => setOpen(false)}>Back</button>
      {error && <span className="error small"> {error}</span>}
    </span>
  );
}

/** A deck's stars after the tournament: the computed ones, or an organiser's choice. */
export function SetStars({ id, playerId, stars }: { id: string; playerId: number; stars: number | null }) {
  const { run, busy } = useTournamentAction(id);
  return (
    <select value={stars ?? 0} disabled={busy} aria-label="Stars" onChange={(e) => void run("stars", { playerId, stars: Number(e.target.value) })}>
      {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{"★".repeat(n) || "none"}</option>)}
    </select>
  );
}
