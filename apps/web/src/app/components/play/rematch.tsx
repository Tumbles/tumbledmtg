"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { clockById } from "@/lib/play-config";
import { call, DeckChoice } from "./play-client";

interface State {
  kind: "human" | "bot";
  opponent: string;
  bestOf: number;
  clock: string;
  status: "choose" | "waiting" | "started";
  matchId?: string;
}

const go = (id: string) => window.location.replace(`/matches/${id}/play`);

/** Starts the rematch: at once against TumbleBot, after both players have chosen a deck against a person. */
export function Rematch({ matchId }: { matchId: string }) {
  const [state, setState] = useState<State | null>(null);
  const [deckId, setDeckId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  // The site may hear that the last match ended a moment after the player does
  const post = async (body: Record<string, unknown>) => {
    for (let tries = 0; ; tries++) {
      const res = await call("POST", "/api/play/rematch", { matchId, ...body });
      if (res.status === 409 && tries < 10 && String(res.data.error).startsWith("Finish your current")) {
        await new Promise((done) => setTimeout(done, 700));
        continue;
      }
      return res;
    }
  };

  useEffect(() => {
    let live = true;
    const look = async () => {
      const res = await call("GET", `/api/play/rematch?matchId=${encodeURIComponent(matchId)}`);
      if (!live) return;
      if (!res.ok) return setError(String(res.data.error ?? "Something went wrong."));
      const s = res.data as unknown as State;
      setState(s);
      if (s.status === "started" && s.matchId) go(s.matchId);
    };
    void look();
    const timer = setInterval(() => void look(), 1500);
    return () => { live = false; clearInterval(timer); };
  }, [matchId]);

  useEffect(() => {
    if (state?.kind !== "bot" || started.current) return;
    started.current = true;
    void post({}).then((res) => {
      if (res.ok && typeof res.data.matchId === "string") go(res.data.matchId);
      else setError(String(res.data.error ?? "Something went wrong."));
    });
  });

  const pick = async () => {
    setBusy(true);
    setError(null);
    const res = await post({ deckId });
    setBusy(false);
    if (!res.ok) setError(String(res.data.error ?? "Something went wrong."));
    else if (typeof res.data.matchId === "string") go(res.data.matchId);
    else setState((s) => (s ? { ...s, status: "waiting" } : s));
  };
  const back = async () => {
    await call("DELETE", `/api/play/rematch?matchId=${encodeURIComponent(matchId)}`);
    setState((s) => (s ? { ...s, status: "choose" } : s));
  };

  if (error && !state) return <div className="auth auth-panel"><h1>Rematch</h1><p className="error" role="alert">{error}</p><p><Link href="/play">Play menu</Link></p></div>;
  if (!state || state.kind === "bot") {
    return <div className="auth auth-panel"><h1>Starting your game…</h1>{error && <p className="error" role="alert">{error}</p>}<p><Link href="/play">Play menu</Link></p></div>;
  }
  return (
    <div className="auth auth-panel">
      <h1>Rematch against {state.opponent}</h1>
      <p className="muted">Best of {state.bestOf} · {clockById(state.clock)?.label ?? state.clock}</p>
      {state.status === "waiting" ? (
        <>
          <p>Waiting for {state.opponent} to choose a deck…</p>
          <button type="button" className="secondary" onClick={() => void back()}>Choose another deck</button>
        </>
      ) : (
        <form className="play-dialog" onSubmit={(e) => { e.preventDefault(); void pick(); }}>
          <DeckChoice value={deckId} onChange={setDeckId} publicTab />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><button disabled={busy || !deckId}>{busy ? "Starting…" : "Play"}</button></div>
        </form>
      )}
      <p><Link href="/play">Play menu</Link></p>
    </div>
  );
}
