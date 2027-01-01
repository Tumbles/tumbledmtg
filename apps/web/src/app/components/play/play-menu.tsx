"use client";
import { PlayerLink } from "../avatar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { OpenGameView, PlayState } from "@/lib/play";
import { CLOCK_CHOICES, clockById, DEFAULT_BEST_OF, PLAY_FORMATS, QUEUES, SOURCE_LABELS, type QueueDef } from "@/lib/play-config";
import { STRUCTURE_LABELS } from "@/lib/tournament-config";
import { BotFace } from "../bot-face";
import { LocalTime } from "../tournaments/local-time";
import { TournamentButton } from "../tournaments/tournament-buttons";
import { ALERT_KEY, queueAlertOn, call, DeckChoice, Modal, SignInGate, useGated, usePlayState } from "./play-client";

export const gameLabel = (g: { format: string; bestOf: number; clock: string }) =>
  `Best of ${g.bestOf} · ${clockById(g.clock)?.label ?? g.clock}`;

/** The sign-in popup for play buttons outside the play menu (profiles, share links). */
export function PlayShell({ signedIn, discord, next, children }: { signedIn: boolean; discord: boolean; next: string; children: ReactNode }) {
  return <SignInGate signedIn={signedIn} discord={discord} next={next}>{children}</SignInGate>;
}

/** With `play`, a new match opens straight in the game client. */
function useAction(play = false) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (method: string, url: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    const res = await call(method, url, body);
    setBusy(false);
    if (!res.ok) setError(String(res.data.error ?? "Something went wrong."));
    else if (typeof res.data.matchId === "string") {
      if (play) window.location.assign(`/matches/${res.data.matchId}/play`);
      else router.push(`/matches/${res.data.matchId}`);
    }
    return res;
  };
  return { run, error, busy };
}

// ── The one popup for every way into a game ──────────────────────────────

export type DialogSpec =
  | { kind: "queue"; queue: QueueDef }
  | { kind: "league"; queue: QueueDef }
  | { kind: "join"; game: OpenGameView }
  | { kind: "accept"; game: OpenGameView }
  | { kind: "create" }
  | { kind: "ai" }
  | { kind: "challenge"; username: string; name: string };

export function PlayDialog({ spec, onClose }: { spec: DialogSpec; onClose: () => void }) {
  if (spec.kind === "ai") return <AiDialog onClose={onClose} />;
  return <GameDialog spec={spec} onClose={onClose} />;
}

/** Play vs AI: the player's deck, the AI's deck (a random public deck unless chosen) and best of 1 or 3. Unrated, no clock. */
function AiDialog({ onClose }: { onClose: () => void }) {
  const { run, error, busy } = useAction(true);
  const [deckId, setDeckId] = useState("");
  const [aiDeckId, setAiDeckId] = useState("");
  const [aiMode, setAiMode] = useState<"bot" | "random" | "own">("bot");
  const pickAi = aiMode === "own";
  const [botDecks, setBotDecks] = useState(true);
  useEffect(() => {
    fetch("/api/play/bot-decks").then((r) => r.json()).then((j: { available?: boolean }) => {
      if (j.available === false) { setBotDecks(false); setAiMode((m) => (m === "bot" ? "random" : m)); }
    }).catch(() => {});
  }, []);
  const [bestOf, setBestOf] = useState(1);
  const submit = async () => {
    await run("POST", "/api/play/ai", { deckId, aiDeckId: pickAi ? aiDeckId : "", aiMode, bestOf });
  };
  return (
    <Modal title="Play vs TumbleBot" onClose={onClose}>
      <form className="play-dialog" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <p className="muted">No clock</p>
        <div className="settings">
          <label>Games
            <button type="button" className="toggle-btn" onClick={() => setBestOf(bestOf === 1 ? 3 : 1)}>Best of {bestOf}</button>
          </label>
          <label className="bot-deck">TumbleBot&apos;s Deck
            <button type="button" className="toggle-btn" onClick={() => setAiMode(aiMode === "bot" ? "random" : aiMode === "random" ? "own" : botDecks ? "bot" : "random")}>{aiMode === "bot" ? "TumbleBot's choice" : aiMode === "random" ? "Random ★ deck" : "Your choice"}</button>
            {aiMode !== "bot" && <span className="bot-note">TumbleBot pilots some decks better than others</span>}
          </label>
        </div>
        <DeckChoice value={deckId} onChange={setDeckId} publicTab />
        {pickAi && <DeckChoice value={aiDeckId} onChange={setAiDeckId} publicTab botTab remember={false} name="aiDeck" legend="TumbleBot's deck" />}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="secondary" type="button" onClick={onClose}>Back</button>
          <button disabled={busy || !deckId || (pickAi && !aiDeckId)}>{busy ? "Starting…" : "Start game"}</button>
        </div>
      </form>
    </Modal>
  );
}

function GameDialog({ spec, onClose }: { spec: Exclude<DialogSpec, { kind: "ai" }>; onClose: () => void }) {
  const { run, error, busy } = useAction();
  const [deckId, setDeckId] = useState("");
  const [bestOf, setBestOf] = useState(DEFAULT_BEST_OF);
  const [clock, setClock] = useState(CLOCK_CHOICES[DEFAULT_BEST_OF]!.default);
  const [password, setPassword] = useState("");
  const settings = spec.kind === "create" || spec.kind === "challenge";
  const game = spec.kind === "join" || spec.kind === "accept" ? spec.game : null;

  const title = { queue: `Play a ${spec.kind === "queue" ? spec.queue.label.toLowerCase() : ""} game`, league: "Start a league run", join: `Join ${game?.host}'s game`, accept: `${game?.host} challenges you`, create: "Create a custom game", challenge: `Challenge ${spec.kind === "challenge" ? spec.name : ""}` }[spec.kind];
  const action = { queue: "Find an opponent", league: "Start run", join: "Join game", accept: "Accept", create: "Create game", challenge: "Send challenge" }[spec.kind];

  const submit = async () => {
    const res =
      spec.kind === "queue" ? await run("POST", "/api/play/queue", { queue: spec.queue.id, deckId })
      : spec.kind === "league" ? await run("POST", "/api/play/league", { deckId })
      : game ? await run("POST", `/api/play/games/${game.id}/join`, { deckId, password })
      : await run("POST", "/api/play/games", { format: PLAY_FORMATS[0], bestOf, clock, deckId, password: spec.kind === "create" ? password : undefined, invite: spec.kind === "challenge" ? spec.username : undefined });
    if (res.ok) onClose();
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form className="play-dialog" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {(spec.kind === "queue" || spec.kind === "league") && <p className="muted">{gameLabel(spec.queue)}</p>}
        {spec.kind === "league" && <p className="small">5 best-of-3 matches. Finishing with 3, 4 or 5 wins earns 2, 3 or 5 points. This list becomes public when the run ends.</p>}
        {game && <p className="muted">{gameLabel(game)}</p>}
        {settings && (
          <div className="settings">
            <label>Games
              <button type="button" className="toggle-btn" onClick={() => { const b = bestOf === 3 ? 1 : 3; setBestOf(b); setClock(CLOCK_CHOICES[b]!.default); }}>Best of {bestOf}</button>
            </label>
            <label>Clock
              <button type="button" className="toggle-btn" onClick={() => { const ids = CLOCK_CHOICES[bestOf]!.ids; setClock(ids[(ids.indexOf(clock) + 1) % ids.length]!); }}>{clockById(clock)!.label}</button>
            </label>
            {spec.kind === "create" && <label>Password <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="None" maxLength={100} /></label>}
          </div>
        )}
        {game?.locked && <label>Password <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></label>}
        <DeckChoice value={deckId} onChange={setDeckId} publicTab />
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="secondary" type="button" onClick={onClose}>Back</button>
          <button disabled={busy || !deckId}>{action}</button>
        </div>
      </form>
    </Modal>
  );
}

/** A button that opens a play popup (or the sign-in popup when signed out). */
export function PlayButton({ spec, className, children }: { spec: DialogSpec; className?: string; children: ReactNode }) {
  const gated = useGated();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={gated(() => setOpen(true))}>{children}</button>
      {open && <PlayDialog spec={spec} onClose={() => setOpen(false)} />}
    </>
  );
}

// ── Page parts ───────────────────────────────────────────────────────────

function CloseButton({ id, label }: { id: string; label: string }) {
  const { run, busy } = useAction();
  return <button className="secondary" disabled={busy} onClick={() => void run("DELETE", `/api/play/games/${id}`)}>{label}</button>;
}

function CopyLink({ id }: { id: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="secondary" onClick={() => void navigator.clipboard.writeText(`${location.origin}/play/game/${id}`).then(() => setDone(true))}>
      {done ? "Copied" : "Copy link"}
    </button>
  );
}

/** The league run in progress: deck, record and Drop from league (which asks first). */
function RunNotice({ run }: { run: NonNullable<NonNullable<PlayState["me"]>["leagueRun"]> }) {
  const { run: act, busy, error } = useAction();
  const [sure, setSure] = useState(false);
  return (
    <div className="run-box">
      <span>Run in progress: <b>{run.deckName}</b> · {run.wins}–{run.losses}{error && <span className="error"> · {error}</span>}</span>
      {sure ? (
        <>
          <span className="small">Drop from the league? Your run ends now at {run.wins}–{run.losses}, its deck becomes public, and this can't be undone.</span>
          <button disabled={busy} onClick={() => void act("DELETE", "/api/play/league").then(() => setSure(false))}>Yes, drop</button>
          <button className="secondary" onClick={() => setSure(false)}>Stay in</button>
        </>
      ) : <button className="secondary" onClick={() => setSure(true)}>Drop from league</button>}
    </div>
  );
}

/** Things that need the player now: their match, challenges to and from them. */
function Notices({ s }: { s: PlayState }) {
  const me = s.me;
  if (!me) return null;
  const m = me.match;
  return (
    <>
      {m && (
        <div className="notice go">
          <span>Your match against <b>{m.opponent}</b> {m.status === "playing" ? "is in progress" : "is ready"}.</span>
          <a className="button" href={`/matches/${m.id}/play`}>Go to match</a>
          <Link className="small" href={`/matches/${m.id}`}>Match page</Link>
        </div>
      )}
      {s.games.filter((g) => g.invitedId === me.id).map((g) => (
        <div key={g.id} className="notice">
          <span><b>{g.host}</b> challenges you · {gameLabel(g)}</span>
          <PlayButton spec={{ kind: "accept", game: g }}>Accept</PlayButton>
          <CloseButton id={g.id} label="Decline" />
        </div>
      ))}
      {s.games.filter((g) => g.invitedId && g.hostId === me.id).map((g) => (
        <div key={g.id} className="notice quiet">
          <span>Waiting for <b>{g.invited}</b> to accept your challenge · {gameLabel(g)}</span>
          <CloseButton id={g.id} label="Cancel" />
        </div>
      ))}
    </>
  );
}

function elapsed(since: string, now: number) {
  const sec = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** A queue as a big button: "Play Ranked Game (n)", n = players waiting plus playing in it. */
function QueuePanel({ q, s }: { q: QueueDef; s: PlayState }) {
  const { run, busy, error } = useAction();
  const gated = useGated();
  const league = q.source === "league";
  const myRunInfo = league ? s.me?.leagueRun ?? null : null;
  const hasRun = Boolean(myRunInfo);
  const rank = s.me?.ratings.find((r) => r.format === q.format);
  const [now, setNow] = useState(Date.now());
  const queued = s.me?.queue?.id === q.id ? s.me.queue : null;
  const c = s.queues[q.id] ?? { waiting: 0, playing: 0 };
  useEffect(() => {
    if (!queued) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [queued]);
  const infoKey = `tbld.play.info.${q.id}`;
  const [showInfo, setShowInfo] = useState(false);
  useEffect(() => { try { if (localStorage.getItem(infoKey) === "1") setShowInfo(true); } catch {} }, [infoKey]);
  const toggleInfo = () => { setShowInfo((v) => { try { localStorage.setItem(infoKey, v ? "0" : "1"); } catch {} return !v; }); };
  const details = <div className="queue-info"><p className="muted small">{gameLabel(q)} · <Link href={league ? "/league" : "/ladder"}>{league ? "Standings" : "Ladder"}</Link></p><QueueAlertCheck queueId={q.id} /></div>;
  const visitor = !s.me;
  const count = c.waiting + c.playing;
  const label = visitor ? `Play ${q.label} Game${count > 0 ? ` (${count})` : ""}` : `Play ${q.label} Game (${count})`;
  return (
    <div className="queue-slot">
    <section className="panel hero" data-queue={q.id}>
      <h2>{q.label}</h2>
      {myRunInfo && <RunNotice run={myRunInfo} />}
      {q.rated ? (
        <p className="small queue-rating">{s.me ? (rank?.rating != null ? <>Your rating: <b>{rank.rating}</b>{rank.place != null && <> · Rank <b>#{rank.place}</b></>}</> : <span className="muted">Unrated — play a ranked game to get a rating.</span>) : <>&nbsp;</>}</p>
      ) : !myRunInfo && <p className="small queue-rating" aria-hidden style={{ visibility: "hidden" }}>&nbsp;</p>}
      {queued ? (
        <div className="searching">
          <span className="pulse" aria-hidden />
          <span>Finding an opponent… <span className="muted">{elapsed(queued.since, now)}</span></span>
          <button className="secondary" disabled={busy} onClick={() => void run("DELETE", "/api/play/queue")}>Cancel</button>
        </div>
      ) : hasRun ? (
        <>
          <button className="big" disabled={busy} onClick={gated(() => void run("POST", "/api/play/queue", { queue: q.id }))}>{label}</button>
          {error && <p className="error small">{error}</p>}
        </>
      ) : visitor ? (
        <button className="big secondary signin-btn" onClick={gated(() => undefined)}>Sign in to play</button>
      ) : q.open ? (
        <PlayButton spec={{ kind: league ? "league" : "queue", queue: q }} className="big">{label}</PlayButton>
      ) : (
        <>
          <button className="big" disabled>{label}</button>
          <p className="small muted">Leagues haven&apos;t started yet.</p>
        </>
      )}
      <button type="button" className="link small queue-toggle" aria-expanded={showInfo} onClick={toggleInfo}>{showInfo ? "Hide details ▴" : "Details ▾"}</button>
      {showInfo && details}
    </section>
    {!showInfo && <div className="queue-ghost" aria-hidden>{details}</div>}
    </div>
  );
}

function QueueAlertCheck({ queueId }: { queueId: string }) {
  const [on, setOn] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(typeof Notification !== "undefined");
    setOn(queueAlertOn(queueId));
  }, [queueId]);
  const toggle = async (want: boolean) => {
    if (want && (await Notification.requestPermission()) !== "granted") return;
    try { localStorage.setItem(`${ALERT_KEY}.${queueId}`, want ? "1" : "0"); } catch {}
    setOn(want);
  };
  if (!supported) return null;
  return (
    <label className="check small queue-notify">
      <input type="checkbox" checked={on} onChange={(e) => void toggle(e.target.checked)} /> Notify me when someone is waiting
    </label>
  );
}

/** Play vs AI: a single big button, above the custom games. A visitor gets the deck picker, which needs no account. */
function VsAi({ signedIn }: { signedIn: boolean }) {
  return (
    <PlayButton spec={{ kind: "ai" }} className="big vs-ai-btn"><BotFace size={24} />Play vs TumbleBot</PlayButton>
  );
}

/** What a visitor sees first: TumbleBot, with no account needed. */
function VisitorHero() {
  return (
    <section className="visitor-hero">
      <span className="visitor-hero-icon"><BotFace size={38} /></span>
      <div><h2>Play TumbleBot</h2><p>No account needed. Pick a deck and your game starts right away.</p></div>
      <Link className="button big" href="/play/tumblebot">Pick a deck</Link>
    </section>
  );
}

function CustomGames({ s }: { s: PlayState }) {
  const me = s.me?.id;
  const mine = s.games.filter((g) => g.hostId === me && !g.invitedId);
  const open = s.games.filter((g) => !g.invitedId && g.hostId !== me);
  if (!s.me && !open.length) return null;
  return (
    <section className="panel custom">
      <div className="panel-head">
        <h2>Custom games</h2>
        {!mine.length && <PlayButton spec={{ kind: "create" }} className="secondary">Create custom game</PlayButton>}
      </div>
      {mine.map((g) => (
        <div key={g.id} className="game mine">
          <div><b>Your game</b> <span className="muted">· waiting for an opponent</span><div className="small muted">{gameLabel(g)}{g.locked && " · 🔒"}</div></div>
          <span className="game-actions"><CopyLink id={g.id} /><CloseButton id={g.id} label="Cancel" /></span>
        </div>
      ))}
      {open.map((g) => (
        <div key={g.id} className="game">
          <div>
            <b>{g.host}</b>{g.locked && <span title="Needs a password"> 🔒</span>}
            <div className="small muted">{gameLabel(g)}</div>
          </div>
          <PlayButton spec={{ kind: "join", game: g }}>Join</PlayButton>
        </div>
      ))}
      {!open.length && !mine.length && <p className="muted small">No open games right now.</p>}
    </section>
  );
}

function Tournaments({ s, signedIn }: { s: PlayState; signedIn: boolean }) {
  const gated = useGated();
  const list = signedIn ? s.tournaments : s.tournaments.filter((t) => t.status !== "cancelled");
  if (!signedIn && !list.length) return null;
  return (
    <section className="panel trn-panel">
      <div className="panel-head">
        <h2>Tournaments</h2>
        <Link className="small" href="/tournaments">Tournament History</Link>
      </div>
      {list.map((t) => (
        <div key={t.id} className="game">
          <div>
            <Link href={`/tournaments/${t.id}`}><b>{t.name}</b></Link>
            <div className="small muted">
              {t.status === "running" ? "In progress" : t.status === "waiting" ? "Waiting for players" : <LocalTime iso={t.startsAt} />}</div>
            <div className="small muted">
              {STRUCTURE_LABELS[t.structure] ?? t.structure}{(signedIn || t.players > 0) && <> · {t.players} {t.players === 1 ? "player" : "players"}</>}
              {t.me?.registered && " · you're in"}
            </div>
          </div>
          {signedIn ? <TournamentButton id={t.id} status={t.status} startsAt={t.startsAt} me={t.me} signedIn={signedIn} /> : t.status === "upcoming" && Date.parse(t.startsAt) > Date.now() ? <button className="secondary signin-btn" onClick={gated(() => undefined)}>Sign in to register</button> : null}
        </div>
      ))}
      {!list.length && <p className="muted small">No tournaments scheduled yet.</p>}
    </section>
  );
}

function Online({ s }: { s: PlayState }) {
  const others = s.online.filter((u) => u.id !== s.me?.id);
  if (!s.me && !others.length) return null;
  return (
    <section className="panel online">
      <h2>Online now <span className="muted">{s.online.length}</span></h2>
      {others.map((u) => (
        <div key={u.id} className="who">
          <PlayerLink username={u.username} name={u.name} />
          {u.username && <PlayButton spec={{ kind: "challenge", username: u.username, name: u.name }} className="link">Challenge</PlayButton>}
        </div>
      ))}
      {!others.length && <p className="muted small">Nobody else is online.</p>}
    </section>
  );
}

function LiveGames({ s }: { s: PlayState }) {
  if (!s.me && !s.live.length) return null;
  return (
    <section className="panel online">
      <h2>Watch <span className="muted">{s.live.length}</span></h2>
      {s.live.map((m) => (
        <div key={m.id} className="who">
          <span>{m.players.map((p) => p.name).join(" vs ")} <span className="muted small">{SOURCE_LABELS[m.source] ?? m.source}{m.players.some((p) => p.gamesWon) ? ` · ${m.players.map((p) => p.gamesWon).join("–")}` : ""}</span></span>
          <a className="link" href={`/matches/${m.id}/watch`}>Watch</a>
        </div>
      ))}
      {!s.live.length && <p className="muted small">No games to watch right now.</p>}
    </section>
  );
}

function Menu({ initial, signedIn }: { initial: PlayState; signedIn: boolean }) {
  const live = usePlayState(initial, true, signedIn) ?? initial;
  const s = signedIn ? live : { ...live, me: null };
  return (
    <div className="play-page">
      <div className="play-head">
        <h1>Play TumbledMTG</h1>
        <span className="muted small">{s.me ? `${s.online.length} online · ${s.playing} ${s.playing === 1 ? "game" : "games"} in progress` : [s.online.length > 0 && `${s.online.length} online`, s.playing > 0 && `${s.playing} ${s.playing === 1 ? "game" : "games"} in progress`].filter(Boolean).join(" · ")}</span>
        <span className="spacer" />
        {s.me?.username && <Link className="small" href={`/players/${s.me.username}`}>Your History</Link>}
      </div>
      {s.maintenance && <div className="maintenance-banner" role="alert"><b>Update in Progress</b><span>{s.maintenance}</span></div>}
      <div className="phone-warning" role="note"><span aria-hidden>📱</span><span><b>Playing on a phone doesn&apos;t work well yet.</b> You can still browse, sign up for tournaments and check results here. For a game, use a computer.</span></div>
      <Notices s={s} />
      <div className="play-grid">
        <div className="col main">
          {!s.me && <VisitorHero />}
          <div className="queues">{QUEUES.map((q) => <QueuePanel key={q.id} q={q} s={s} />)}</div>
          <Tournaments s={s} signedIn={Boolean(s.me)} />
        </div>
        <div className="col side">{s.me && <VsAi signedIn={signedIn} />}<CustomGames s={s} /><Online s={s} /><LiveGames s={s} /></div>
      </div>
    </div>
  );
}

export function PlayMenu({ initial, signedIn, discord }: { initial: PlayState; signedIn: boolean; discord: boolean }) {
  return (
    <PlayShell signedIn={signedIn} discord={discord} next="/play">
      <Menu initial={initial} signedIn={signedIn} />
    </PlayShell>
  );
}
