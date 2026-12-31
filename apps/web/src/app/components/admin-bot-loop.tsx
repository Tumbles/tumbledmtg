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

  if (running) {
    const { series } = running;
    return (
      <>
        <p><strong>{running.decks.map((d) => d.name).join(" vs ")}</strong></p>
        <p className="muted small">
          {series ? `Best of three · match ${series.done + 1} (${series.open.wins[0]}–${series.open.wins[1]})` : "Single games"}
          {" · "}{running.games} {running.games === 1 ? "game" : "games"} played
          {running.games > 0 && ` · wins ${running.wins[0]}–${running.wins[1]}`}
        </p>
        <p>
          <a className="button" href={`/matches/${running.id}/watch`}>Watch</a>{" "}
          <button className="secondary" disabled={busy} onClick={() => void send({ stop: true })}>Stop</button>
          {error && <span className="error small"> {error}</span>}
        </p>
      </>
    );
  }
  return (
    <>
      {endedForUpdate && <p className="muted small">Stopped for a game server update.</p>}
      <table className="deck-table">
        <tbody>
          {[0, 1].map((i) => (
            <tr key={i}>
              <td className="small">TumbleBot {i + 1}</td>
              <td>
                <label className="radio" title="From TumbleBot's Choice list"><input type="checkbox" checked={random[i]} onChange={(e) => setRandom(random.map((r, k) => (k === i ? e.target.checked : r)))} /> Random deck</label>
                {!random[i] && <DeckChoice value={pick[i]!} onChange={(id) => setPick((p) => p.map((x, k) => (k === i ? id : x)))} publicTab botTab remember={false} name={`botDeck${i}`} />}
              </td>
            </tr>
          ))}
          <tr>
            <td className="small">Match</td>
            <td>
              <div className="modes" role="radiogroup" aria-label="Match">
                <label className="radio"><input type="radio" name="loopBestOf" checked={bestOf === 3} onChange={() => setBestOf(3)} /> Best of three</label>
                <label className="radio"><input type="radio" name="loopBestOf" checked={bestOf === 1} onChange={() => setBestOf(1)} /> Single games</label>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        <button disabled={busy || [0, 1].some((i) => !random[i] && !pick[i])} onClick={() => void send({ deck1: ref(0), deck2: ref(1), bestOf })}>Start</button>
        {error && <span className="error small"> {error}</span>}
      </p>
    </>
  );
}
