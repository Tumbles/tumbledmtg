"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DeckChoice } from "./play/play-client";

interface Running {
  id: string;
  decks: { seat: number; id: string; name: string }[];
  games: number;
  wins: [number, number];
  bestOf: number;
  series: { open: { games: number; wins: [number, number] }; done: number } | null;
}

/** Start and stop TumbleBot playing itself for spectating (lib/bot-loop.ts). */
export function BotLoopPanel({ running, endedForUpdate }: { running: Running | null; endedForUpdate: boolean }) {
  const router = useRouter();
  // Per side: a deck chosen as in a normal game, or (no deck chosen) a random deck from TumbleBot's Choice list
  const [pick, setPick] = useState(["", ""]);
  const [random, setRandom] = useState([true, true]);
  const [bestOf, setBestOf] = useState(3);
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
  const ref = (i: number) => (random[i] ? "" : pick[i]!);
  const side = (i: number) => (
    <div key={i} style={{ display: "grid", gap: 6 }}>
      <label><input type="checkbox" checked={random[i]} onChange={(e) => setRandom(random.map((r, k) => (k === i ? e.target.checked : r)))} /> {i ? "TumbleBot 2" : "TumbleBot (seat 1)"}: a random deck from TumbleBot&apos;s Choice list</label>
      {!random[i] && <DeckChoice value={pick[i]!} onChange={(id) => setPick((p) => p.map((x, k) => (k === i ? id : x)))} publicTab botTab remember={false} name={`botDeck${i}`} legend={i ? "TumbleBot 2's deck" : "TumbleBot's deck (seat 1)"} />}
    </div>
  );

  if (running) {
    return (
      <div>
        <p>
          <strong>{running.decks.map((d) => d.name).join(" vs ")}</strong> · {running.games} {running.games === 1 ? "game" : "games"} played
          {running.games > 0 && <> · seat 1 {running.wins[0]}, seat 2 {running.wins[1]}</>}
        </p>
        <p className="muted small">
          {running.series
            ? <>Best of three: {running.series.done} {running.series.done === 1 ? "match" : "matches"} decided; in the match now, game {running.series.open.games + 1}, {running.series.open.wins[0]}–{running.series.open.wins[1]}. Ratings change when a match is decided.</>
            : <>Single games: ratings change after every game.</>}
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
      <div style={{ display: "grid", gap: 10, maxWidth: 560 }}>
        {side(0)}
        {side(1)}
        <fieldset style={{ display: "grid", gap: 4 }}>
          <legend className="muted small">How it plays</legend>
          <label><input type="radio" name="loopBestOf" checked={bestOf === 3} onChange={() => setBestOf(3)} /> Best of three: real matches; the decks stay as they are; ratings change once, when a match is decided; then the next match starts</label>
          <label><input type="radio" name="loopBestOf" checked={bestOf === 1} onChange={() => setBestOf(1)} /> Single games: no sideboard; ratings change after every game</label>
        </fieldset>
        <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button disabled={busy || [0, 1].some((i) => !random[i] && !pick[i])} onClick={() => void send({ deck1: ref(0), deck2: ref(1), bestOf })}>Start</button>
          {error && <span className="error small">{error}</span>}
        </span>
      </div>
    </div>
  );
}
