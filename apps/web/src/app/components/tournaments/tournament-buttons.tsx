"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { call, DeckChoice, Modal, useGated } from "../play/play-client";
import { CHECK_IN_MS } from "@/lib/tournament-config";
import { useNow } from "./local-time";

export interface Mine {
  registered: boolean;
  checkedIn: boolean;
  voted: boolean;
  matchId: string | null;
}

/** POSTs an action on a tournament and refreshes the page. */
export function useTournamentAction(id: string) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    const res = await call("POST", `/api/tournaments/${id}`, { action, ...extra });
    setBusy(false);
    if (!res.ok) setError(String(res.data.error ?? "Something went wrong."));
    else router.refresh();
    return res.ok;
  };
  return { run, error, busy };
}

/** The popup that Register opens: the deck choice. Also used to change the registered deck. */
export function RegisterDialog({ id, change, onClose }: { id: string; change?: boolean; onClose: () => void }) {
  const { run, error, busy } = useTournamentAction(id);
  const [deckId, setDeckId] = useState("");
  return (
    <Modal title={change ? "Change your deck" : "Register"} onClose={onClose}>
      <form className="play-dialog" onSubmit={(e) => { e.preventDefault(); void run("register", { deckId }).then((ok) => ok && onClose()); }}>
        <DeckChoice value={deckId} onChange={setDeckId} />
        <p className="small muted">The deck&apos;s newest version is registered. You can change the deck, or register a newer version, until the first match is created. Decklists stay hidden from other players until the tournament begins, when they are published.</p>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="secondary" type="button" onClick={onClose}>Back</button>
          <button disabled={busy || !deckId}>{change ? "Save" : "Register"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** The one button a tournament row needs: Go to match, Register, Check in or the start vote. */
export function TournamentButton({ id, status, startsAt, me, signedIn }: { id: string; status: string; startsAt: string; me: Mine | null; signedIn: boolean }) {
  const gated = useGated();
  const { run, busy } = useTournamentAction(id);
  const [open, setOpen] = useState(false);
  const now = useNow();
  const start = Date.parse(startsAt);
  if (me?.matchId) return <a className="button" href={`/matches/${me.matchId}/play`}>Go to match</a>;
  if (status === "upcoming" && (!me?.registered || !signedIn)) {
    if (now >= start) return null;
    return (
      <>
        <button onClick={gated(() => setOpen(true))}>Register</button>
        {open && <RegisterDialog id={id} onClose={() => setOpen(false)} />}
      </>
    );
  }
  if (me?.registered && !me.checkedIn && (status === "waiting" || (status === "upcoming" && now >= start - CHECK_IN_MS))) {
    return <button disabled={busy} onClick={() => void run("checkIn")}>Check in</button>;
  }
  if (me?.registered && status === "waiting" && me.checkedIn && !me.voted) {
    return <button className="secondary" disabled={busy} onClick={() => void run("vote")}>Start without missing players</button>;
  }
  return null;
}
