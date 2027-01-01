"use client";
import { useState } from "react";

/** Starts a TumbleBot game with this deck at once, signed in or not, and opens the game. */
export function TumbleBotButton({ deckId, label, className = "tb-btn" }: { deckId: string; label: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; current?: string } | null>(null);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/play/tumblebot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deckId }) });
      const data = (await res.json()) as { matchId?: string; error?: string; current?: string };
      if (res.ok && data.matchId) return window.location.assign(`/matches/${data.matchId}/play`);
      setError({ text: data.error ?? "Something went wrong.", current: data.current });
    } catch {
      setError({ text: "Something went wrong." });
    }
    setBusy(false);
  };
  return (
    <span className="tb-start">
      <button type="button" className={className} disabled={busy} onClick={() => void start()}>{busy ? "Starting…" : label}</button>
      {error && <span className="error small" role="alert">{error.text}{error.current && <> <a href={`/matches/${error.current}/play`}>Go to match</a></>}</span>}
    </span>
  );
}
