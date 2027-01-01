"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { spectatable } from "@/lib/play-config";
import { call, usePlayState } from "./play-client";

/** Watch, for anyone else in a match that can be watched (not ranked or league). Go to match, plus Cancel (custom games) or Concede Match (ranked and league), for a player in an unfinished match. Reloads the page when the match changes. */
export function MatchActions({ id, player, status, source }: { id: string; player: boolean; status: string; source: string }) {
  const router = useRouter();
  const active = status === "starting" || status === "playing";
  const s = usePlayState(null, active);
  const first = useRef(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!s) return;
    if (first.current) return void (first.current = false);
    router.refresh();
  }, [s, router]);
  if (!active) return null;
  if (!player) return spectatable(source) ? <p className="match-actions"><a className="button" href={`/matches/${id}/watch`}>Watch</a></p> : null;
  return (
    <p className="match-actions">
      <a className="button" href={`/matches/${id}/play`}>Go to match</a>
      {status === "starting" && (source === "custom" || source === "ai") && (
        <button className="secondary" onClick={async () => {
          const res = await call("DELETE", `/api/matches/${id}`);
          if (res.ok) router.refresh();
          else setError(String(res.data.error ?? "Something went wrong."));
        }}>Cancel match</button>
      )}
      {(source === "queue" || source === "league" || (source === "ai" && status === "playing")) && (
        <button className="secondary" onClick={async () => {
          if (source !== "ai" && !confirm("Concede this match? It counts as a match loss.")) return;
          const res = await call("POST", `/api/matches/${id}/concede`);
          if (res.ok) router.refresh();
          else setError(String(res.data.error ?? "Something went wrong."));
        }}>Concede Match</button>
      )}
      {error && <span className="error">{error}</span>}
    </p>
  );
}
