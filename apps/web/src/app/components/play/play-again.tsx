"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** Starts a TumbleBot game with the deck and opens it. A deck that can't be played any more goes to the deck picker. */
export function PlayAgain({ deckId, previous, auto }: { deckId: string; previous: string | null; auto: boolean }) {
  const [busy, setBusy] = useState(auto);
  const [error, setError] = useState<{ text: string; current?: string } | null>(null);
  const started = useRef(false);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      // The site may hear that the last game ended a moment after the player does
      for (let tries = 0; ; tries++) {
        const res = await fetch("/api/play/tumblebot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deckId }) });
        const data = (await res.json()) as { matchId?: string; error?: string; current?: string };
        if (res.ok && data.matchId) return window.location.replace(`/matches/${data.matchId}/play`);
        if (res.status === 409 && data.current === previous && tries < 10) {
          await new Promise((done) => setTimeout(done, 700));
          continue;
        }
        if (res.status === 400 || res.status === 404) return window.location.replace("/play/tumblebot");
        setError({ text: data.error ?? "Something went wrong.", current: data.current });
        break;
      }
    } catch {
      setError({ text: "Something went wrong." });
    }
    setBusy(false);
  };
  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    void start();
  });
  return (
    <div className="auth auth-panel">
      <h1>{busy ? "Starting your game…" : "Play again"}</h1>
      {error && <p className="error" role="alert">{error.text}{error.current && <> <a href={`/matches/${error.current}/play`}>Go to match</a></>}</p>}
      {!busy && <button type="button" onClick={() => void start()}>Play again</button>}
      <p><Link href="/play/tumblebot">Try another deck</Link></p>
    </div>
  );
}
