"use client";
import { useState } from "react";
import { TournamentButton, RegisterDialog, useTournamentAction, type Mine } from "./tournament-buttons";
import { useNow } from "./local-time";
import { CHECK_IN_MS, REMOVE_MISSING_MS, VOTE_AFTER_MS } from "@/lib/tournament-config";
import { PlayShell } from "../play/play-menu";

export interface MeView extends Mine {
  canRegister: boolean;
  canChangeDeck: boolean;
  canCheckIn: boolean;
  canVote: boolean;
  canDrop: boolean;
  dropped: boolean;
  removed: boolean;
}

const mmss = (ms: number) => `${Math.max(0, Math.ceil(ms / 60_000))} min`;

/** What the viewer can do on a tournament page, and what the tournament is waiting for. */
export function TournamentActions(p: {
  id: string; status: string; startsAt: string; signedIn: boolean; discord: boolean; me: MeView | null; missing: number; checked: number; votes: number; legacy: boolean;
}) {
  const { run, error, busy } = useTournamentAction(p.id);
  const [dialog, setDialog] = useState<"register" | "change" | null>(null);
  const now = useNow(5_000);
  const start = Date.parse(p.startsAt);
  const me = p.me;
  if (p.legacy) return null;
  return (
    <PlayShell signedIn={p.signedIn} discord={p.discord} next={`/tournaments/${p.id}`}>
      <div className="tournament-actions">
        <TournamentButton id={p.id} status={p.status} startsAt={p.startsAt} me={me} signedIn={p.signedIn} />
        {me?.canChangeDeck && <button className="secondary" onClick={() => setDialog("change")}>Change deck</button>}
        {me?.registered && (p.status === "upcoming" || p.status === "waiting") && !me.checkedIn && <button className="secondary" disabled={busy} onClick={() => void run("unregister")}>Unregister</button>}
        {me?.canDrop && <button className="secondary" disabled={busy} onClick={() => { if (confirm("Drop from the tournament? You won't be paired again.")) void run("drop"); }}>Drop</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {p.status === "upcoming" && me?.registered && !me.checkedIn && now < start - CHECK_IN_MS && <p className="muted small">You&apos;re registered. Check-in opens 30 minutes before the start.</p>}
      {p.status === "upcoming" && me?.registered && me.checkedIn && <p className="muted small">You&apos;re checked in.</p>}
      {p.status === "waiting" && (
        <p className="notice quiet">
          Waiting for {p.missing} {p.missing === 1 ? "player" : "players"} to check in ({p.votes} of {p.checked} checked-in players voted to start without {p.missing === 1 ? "them" : "those"}).
          {" "}Missing players are removed {mmss(start + REMOVE_MISSING_MS - now)} after the start{now >= start + VOTE_AFTER_MS ? ", or when two thirds of checked-in players vote to start" : ""}.
        </p>
      )}
      {dialog && <RegisterDialog id={p.id} change={dialog === "change"} onClose={() => setDialog(null)} />}
    </PlayShell>
  );
}
