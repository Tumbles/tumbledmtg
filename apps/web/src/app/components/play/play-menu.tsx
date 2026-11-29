"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { OpenGameView, PlayState } from "@/lib/play";
import { CLOCKS, clockById, DEFAULT_CLOCK, PLAY_FORMATS, QUEUES } from "@/lib/play-config";
import { ALERT_KEY, call, DeckPicker, DeckProvider, SignInGate, useDeck, useGated, usePlayState } from "./play-client";

const FORMAT_NAMES: Record<string, string> = { standard: "Standard", duplex: "Duplex" };
export const gameLabel = (g: { format: string; bestOf: number; clock: string }) =>
  `${FORMAT_NAMES[g.format] ?? g.format} · Best of ${g.bestOf} · ${clockById(g.clock)?.label ?? g.clock}`;

/** Sign-in popup and deck choice for play controls outside the play menu (profiles, share links). */
export function PlayShell({ signedIn, discord, next, children }: { signedIn: boolean; discord: boolean; next: string; children: ReactNode }) {
  return (
    <SignInGate signedIn={signedIn} discord={discord} next={next}>
      <DeckProvider signedIn={signedIn}>{children}</DeckProvider>
    </SignInGate>
  );
}

function useAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (method: string, url: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    const res = await call(method, url, body);
    setBusy(false);
    if (!res.ok) setError(String(res.data.error ?? "Something went wrong."));
    else if (typeof res.data.matchId === "string") router.push(`/matches/${res.data.matchId}`);
    return res;
  };
  return { run, error, busy };
}

/** Create a custom game, or challenge `invite` (a username). */
export function GameForm({ invite, onDone }: { invite?: string; onDone?: () => void }) {
  const gated = useGated();
  const { deckId } = useDeck();
  const { run, error, busy } = useAction();
  const [bestOf, setBestOf] = useState(1);
  const [clock, setClock] = useState(DEFAULT_CLOCK);
  const [password, setPassword] = useState("");
  const submit = gated(async () => {
    const res = await run("POST", "/api/play/games", { format: PLAY_FORMATS[0], bestOf, clock, deckId, password, invite });
    if (res.ok) {
      setPassword("");
      onDone?.();
    }
  });
  return (
    <form className="game-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label>Format <select disabled><option>Standard</option></select></label>
      <label>
        Games
        <select value={bestOf} onChange={(e) => setBestOf(Number(e.target.value))}>
          <option value={1}>Best of 1</option>
          <option value={3}>Best of 3</option>
        </select>
      </label>
      <label>
        Clock
        <select value={clock} onChange={(e) => setClock(e.target.value)}>
          {CLOCKS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      {!invite && <label>Password <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Optional" maxLength={100} /></label>}
      <button disabled={busy}>{invite ? "Send challenge" : "Create game"}</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

function JoinButton({ game, label = "Join" }: { game: OpenGameView; label?: string }) {
  const gated = useGated();
  const { deckId } = useDeck();
  const { run, error, busy } = useAction();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const join = gated(() => {
    if (game.locked && !asking) return setAsking(true);
    void run("POST", `/api/play/games/${game.id}/join`, { deckId, password });
  });
  return (
    <span className="join">
      {asking && <input type="password" aria-label="Password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && join()} autoFocus />}
      <button onClick={join} disabled={busy}>{label}</button>
      {error && <span className="error small">{error}</span>}
    </span>
  );
}

function CloseButton({ id, label }: { id: string; label: string }) {
  const { run, busy } = useAction();
  return <button className="secondary" disabled={busy} onClick={() => void run("DELETE", `/api/play/games/${id}`)}>{label}</button>;
}

function CopyLink({ id }: { id: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="secondary" onClick={() => void navigator.clipboard.writeText(`${location.origin}/play/game/${id}`).then(() => setDone(true))}>
      {done ? "Link copied" : "Copy link"}
    </button>
  );
}

function CurrentMatch({ m }: { m: NonNullable<NonNullable<PlayState["me"]>["match"]> }) {
  return (
    <div className="banner">
      <span>Your match against <b>{m.opponent}</b> {m.status === "playing" ? "is in progress" : "is ready"}.</span>
      <a className="button" href={`/matches/${m.id}/play`}>Go to match</a>
      <Link href={`/matches/${m.id}`}>Match page</Link>
    </div>
  );
}

function CustomGames({ s }: { s: PlayState }) {
  const me = s.me?.id;
  const mine = s.games.filter((g) => g.hostId === me && !g.invitedId);
  const open = s.games.filter((g) => !g.invitedId && g.hostId !== me);
  return (
    <>
      {mine.map((g) => (
        <div key={g.id} className="row mine">
          <span>Waiting for an opponent · {gameLabel(g)}{g.locked && " · 🔒"}</span>
          <CopyLink id={g.id} />
          <CloseButton id={g.id} label="Cancel" />
        </div>
      ))}
      <h2>Open games</h2>
      {open.length ? (
        <table className="games">
          <tbody>
            {open.map((g) => (
              <tr key={g.id}>
                <td>{g.hostUsername ? <Link href={`/players/${g.hostUsername}`}>{g.host}</Link> : g.host}</td>
                <td>{gameLabel(g)}</td>
                <td>{g.locked && <span title="Password">🔒</span>}</td>
                <td><JoinButton game={g} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No open games.</p>}
      {!mine.length && (
        <>
          <h2>Create a game</h2>
          <GameForm />
        </>
      )}
    </>
  );
}

/** Challenges to and from the viewer, shown above the tabs. */
function Challenges({ s }: { s: PlayState }) {
  const me = s.me?.id;
  return (
    <>
      {s.games.filter((g) => g.invitedId === me).map((g) => (
        <div key={g.id} className="row challenge">
          <span><b>{g.host}</b> challenges you · {gameLabel(g)}</span>
          <JoinButton game={g} label="Accept" />
          <CloseButton id={g.id} label="Decline" />
        </div>
      ))}
      {s.games.filter((g) => g.invitedId && g.hostId === me).map((g) => (
        <div key={g.id} className="row mine">
          <span>Waiting for <b>{g.invited}</b> to accept · {gameLabel(g)}</span>
          <CloseButton id={g.id} label="Cancel" />
        </div>
      ))}
    </>
  );
}

function elapsed(since: string, now: number) {
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Queues({ s }: { s: PlayState }) {
  const gated = useGated();
  const { deckId } = useDeck();
  const { run, error, busy } = useAction();
  const [now, setNow] = useState(Date.now());
  const queued = s.me?.queue;
  useEffect(() => {
    if (!queued) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [queued]);
  return (
    <>
      <table className="games">
        <tbody>
          {QUEUES.map((q) => (
            <tr key={q.id}>
              <td><b>{q.label}</b></td>
              <td>Best of {q.bestOf} · {clockById(q.clock)?.label}</td>
              <td className="muted">{s.queues[q.id] ?? 0} waiting</td>
              <td>
                {queued?.id === q.id ? (
                  <span className="join">
                    <span>In queue {elapsed(queued.since, now)}</span>
                    <button className="secondary" disabled={busy} onClick={() => void run("DELETE", "/api/play/queue")}>Leave</button>
                  </span>
                ) : (
                  <button disabled={busy} onClick={gated(() => void run("POST", "/api/play/queue", { queue: q.id, deckId }))}>Join queue</button>
                )}
              </td>
            </tr>
          ))}
          <tr className="muted"><td><b>Standard · Ranked</b></td><td colSpan={3}>Coming with ratings</td></tr>
        </tbody>
      </table>
      {error && <p className="error">{error}</p>}
      <QueueAlertToggle />
    </>
  );
}

function QueueAlertToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try { setOn(localStorage.getItem(ALERT_KEY) === "1" && Notification.permission === "granted"); } catch {}
  }, []);
  const toggle = async (want: boolean) => {
    if (want && (await Notification.requestPermission()) !== "granted") return;
    try { localStorage.setItem(ALERT_KEY, want ? "1" : "0"); } catch {}
    setOn(want);
  };
  if (typeof Notification === "undefined") return null;
  return (
    <label className="check">
      <input type="checkbox" checked={on} onChange={(e) => void toggle(e.target.checked)} /> Notify me when someone joins a queue (while the site is open)
    </label>
  );
}

function OnlineList({ s }: { s: PlayState }) {
  const [challenging, setChallenging] = useState<string | null>(null);
  const gated = useGated();
  return (
    <aside className="online">
      <h2>Online now ({s.online.length})</h2>
      {s.online.map((u) => (
        <div key={u.id}>
          <div className="who">
            {u.username ? <Link href={`/players/${u.username}`}>{u.name}</Link> : u.name}
            {u.id !== s.me?.id && u.username && (
              <button className="link" onClick={gated(() => setChallenging(challenging === u.username ? null : u.username))}>Challenge</button>
            )}
          </div>
          {challenging === u.username && <GameForm invite={u.username!} onDone={() => setChallenging(null)} />}
        </div>
      ))}
      {!s.online.length && <p className="muted small">Nobody is online.</p>}
    </aside>
  );
}

const TABS = [
  { id: "custom", label: "Custom games" },
  { id: "queues", label: "Queues" },
  { id: "league", label: "League", later: true },
  { id: "tournaments", label: "Tournaments", later: true },
] as const;
const TAB_KEY = "tbld.playTab";

function Menu({ initial, signedIn }: { initial: PlayState; signedIn: boolean }) {
  const s = usePlayState(initial) ?? initial;
  const [tab, setTab] = useState<string>("custom");
  useEffect(() => {
    try { const t = localStorage.getItem(TAB_KEY); if (t === "custom" || t === "queues") setTab(t); } catch {}
  }, []);
  const choose = (id: string) => {
    setTab(id);
    try { localStorage.setItem(TAB_KEY, id); } catch {}
  };
  const inQueues = Object.values(s.queues).reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="play-head">
        <h1>Play</h1>
        <span className="muted">{s.online.length} online · {inQueues} in queues · {s.playing} {s.playing === 1 ? "game" : "games"} in progress</span>
      </div>
      {s.me?.match && <CurrentMatch m={s.me.match} />}
      {s.me && <Challenges s={s} />}
      <div className="play-layout">
        <div>
          <DeckPicker />
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? "tab on" : "tab"} disabled={"later" in t} onClick={() => choose(t.id)} title={"later" in t ? "Coming later" : undefined}>
                {t.label}{"later" in t && <span className="small muted"> · later</span>}
              </button>
            ))}
          </nav>
          {tab === "queues" ? <Queues s={s} /> : <CustomGames s={s} />}
          {signedIn && s.me?.username && <p className="small"><Link href={`/players/${s.me.username}`}>Your match history</Link></p>}
        </div>
        <OnlineList s={s} />
      </div>
    </>
  );
}

export function PlayMenu({ initial, signedIn, discord }: { initial: PlayState; signedIn: boolean; discord: boolean }) {
  return (
    <PlayShell signedIn={signedIn} discord={discord} next="/play">
      <Menu initial={initial} signedIn={signedIn} />
    </PlayShell>
  );
}

/** The share-link page's join button. */
export function JoinShared({ game }: { game: OpenGameView }) {
  return (
    <>
      <DeckPicker />
      <JoinButton game={game} label="Join game" />
    </>
  );
}
