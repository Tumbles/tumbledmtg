"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { PlayState } from "@/lib/play";
import { SignInForm } from "../auth-forms";

// ── Live state: one event stream per tab, shared by every component ──────

let source: EventSource | null = null;
let latest: PlayState | null = null;
const listeners = new Set<(s: PlayState) => void>();

function connect() {
  if (source) return;
  source = new EventSource("/api/play/events");
  source.onmessage = (e) => {
    latest = JSON.parse(e.data) as PlayState;
    for (const fn of listeners) fn(latest);
  };
}

/** Drops the shared stream and cached state, e.g. after signing in or out. */
export function resetPlayState() {
  source?.close();
  source = null;
  latest = null;
}

/** The play state, kept up to date by server-sent events. Pass the page's signed-in flag so a stream opened under another identity is discarded. */
export function usePlayState(initial: PlayState | null = null, enabled = true, signedIn?: boolean): PlayState | null {
  const [state, setState] = useState<PlayState | null>(latest ?? initial);
  useEffect(() => {
    if (!enabled) return;
    if (signedIn !== undefined && Boolean(latest?.me) !== signedIn && latest) resetPlayState();
    connect();
    listeners.add(setState);
    if (latest) setState(latest);
    return () => void listeners.delete(setState);
  }, [enabled, signedIn]);
  return state;
}

export const ALERT_KEY = "tbld.queueAlerts";
/** Whether this queue's "notify me" box is ticked (falls back to the old single setting until a box is touched). */
export function queueAlertOn(queueId: string): boolean {
  try {
    const own = localStorage.getItem(`${ALERT_KEY}.${queueId}`);
    return (own ?? localStorage.getItem(ALERT_KEY)) === "1" && Notification.permission === "granted";
  } catch { return false; }
}

export async function call(method: string, url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

// ── Popups ───────────────────────────────────────────────────────────────

export function Modal({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={typeof title === "string" ? title : undefined}>
        <button className="icon close" aria-label="Close" onClick={onClose}>×</button>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

// ── Sign-in popup: any play button pressed while signed out opens it ─────

const SignInContext = createContext<{ signedIn: boolean; ask: () => void }>({ signedIn: true, ask: () => {} });

export function SignInGate({ signedIn, discord, next, children }: { signedIn: boolean; discord: boolean; next: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <SignInContext.Provider value={{ signedIn, ask: () => setOpen(true) }}>
      {children}
      {open && (
        <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="modal auth-modal" role="dialog" aria-label="Sign in to play">
            <button className="icon close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            <SignInForm discord={discord} popup next={next} title="Sign in to play" onDone={() => window.location.reload()} />
          </div>
        </div>
      )}
    </SignInContext.Provider>
  );
}

/** Wraps a play action: signed out, it opens the sign-in popup instead. */
export function useGated() {
  const { signedIn, ask } = useContext(SignInContext);
  return <A extends unknown[]>(fn: (...args: A) => unknown) => (...args: A) => (signedIn ? fn(...args) : ask());
}

// ── Deck choice, inside each play popup ──────────────────────────────────

interface PlayDeck {
  id: string;
  name: string;
  format: string;
  owner: string;
  stars: number;
  problem: string | null;
}

interface DeckLists {
  mine: PlayDeck[];
  pub: PlayDeck[];
  bot: PlayDeck[];
}

const DECK_KEY = "tbld.playDeck";
let deckList: Promise<DeckLists> | null = null;

/** The user's decks, the public decks and TumbleBot's Choice decks for online play, loaded once per page. Each list is already in display order. */
function useDecks(): DeckLists | null {
  const [decks, setDecks] = useState<DeckLists | null>(null);
  useEffect(() => {
    deckList ??= call("GET", "/api/play/decks").then(({ data }) => ({ mine: (data.decks as PlayDeck[] | undefined) ?? [], pub: (data.publicDecks as PlayDeck[] | undefined) ?? [], bot: (data.botDecks as PlayDeck[] | undefined) ?? [] }));
    void deckList.then(setDecks);
  }, []);
  return decks;
}

/**
 * A list of decks to pick one from, with a filter bar; starts on the deck used last. With `publicTab`, a second tab lists public decks.
 * With `botTab` (a deck for TumbleBot), a TumbleBot's Choice tab comes first and is the one open.
 * `remember` false (the AI's deck): starts with nothing chosen and doesn't change the deck used last. `name` keeps two lists in one form apart.
 */
export function DeckChoice({ value, onChange, publicTab = false, botTab = false, remember = true, name = "deck", legend }: {
  value: string; onChange: (id: string) => void; publicTab?: boolean; botTab?: boolean; remember?: boolean; name?: string; legend?: string;
}) {
  const decks = useDecks();
  const [tab, setTab] = useState<"bot" | "mine" | "pub">(botTab ? "bot" : "mine");
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (!decks || value || !remember) return;
    let saved = "";
    try { saved = localStorage.getItem(DECK_KEY) ?? ""; } catch {}
    const usable = decks.mine.filter((d) => !d.problem);
    const pick = usable.find((d) => d.id === saved) ?? usable[0];
    if (pick) onChange(pick.id);
  }, [decks, value, onChange]);
  if (!decks) return <p className="muted">Loading your decks…</p>;
  if (!decks.mine.length && !(publicTab && decks.pub.length) && !(botTab && decks.bot.length)) return <p>You have no saved decks. <a href="/build">Build one</a> to play.</p>;
  const shown = tab === "bot" ? decks.bot : tab === "pub" ? decks.pub : decks.mine;
  const others = tab !== "mine"; // other players' names are shown and searched
  const q = filter.trim().toLowerCase();
  const list = q ? shown.filter((d) => d.name.toLowerCase().includes(q) || (others && d.owner?.toLowerCase().includes(q))) : shown;
  return (
    <fieldset className="deck-choice">
      {legend && <legend>{legend}</legend>}
      {publicTab ? (
        <div className="deck-tabs" role="tablist">
          {botTab && <button type="button" role="tab" aria-selected={tab === "bot"} className={tab === "bot" ? "on" : ""} onClick={() => setTab("bot")}>TumbleBot&apos;s Choice</button>}
          <button type="button" role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "on" : ""} onClick={() => setTab("mine")}>Saved decks</button>
          <button type="button" role="tab" aria-selected={tab === "pub"} className={tab === "pub" ? "on" : ""} onClick={() => setTab("pub")}>Public decks</button>
        </div>
      ) : !legend && <legend>Your deck</legend>}
      <input type="search" className="deck-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={others ? "Filter by deck or player" : "Filter your decks"} aria-label="Filter decks" />
      <div className="deck-list">
        {list.length === 0 && <p className="muted small">{shown.length ? "No decks match." : tab === "bot" ? "No decks on TumbleBot's Choice list yet." : tab === "pub" ? "No public decks yet." : "You have no saved decks."}</p>}
        {list.map((d) => (
          <label key={d.id} className={d.problem ? "off" : value === d.id ? "on" : ""}>
            <input type="radio" name={name} value={d.id} checked={value === d.id} disabled={Boolean(d.problem)}
              onChange={() => { onChange(d.id); if (remember) try { localStorage.setItem(DECK_KEY, d.id); } catch {} }} />
            <span className="deck-text">
              <span>{d.name}</span>
              {others && <span className="small muted">by {d.owner}{d.stars ? " · " + "★".repeat(d.stars) : ""}</span>}
              {d.problem && <span className="small muted">{d.problem}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
