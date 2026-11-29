"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { call, usePlayState } from "./play-client";

/** Go to match / Cancel for a player in an unfinished match. Reloads the page when the match changes. */
export function MatchActions({ id, player, status }: { id: string; player: boolean; status: string }) {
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
  if (!player || !active) return null;
  return (
    <p className="deck-head">
      <a className="button" href={`/matches/${id}/play`}>Go to match</a>
      {status === "starting" && (
        <button className="secondary" onClick={async () => {
          const res = await call("DELETE", `/api/matches/${id}`);
          if (res.ok) router.refresh();
          else setError(String(res.data.error ?? "Something went wrong."));
        }}>Cancel match</button>
      )}
      {error && <span className="error">{error}</span>}
    </p>
  );
}
