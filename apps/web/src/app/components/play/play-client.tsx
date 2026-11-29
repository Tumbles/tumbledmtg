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

/** The play state, kept up to date by server-sent events. */
export function usePlayState(initial: PlayState | null = null, enabled = true): PlayState | null {
  const [state, setState] = useState<PlayState | null>(latest ?? initial);
  useEffect(() => {
    if (!enabled) return;
    connect();
    listeners.add(setState);
    if (latest) setState(latest);
    return () => void listeners.delete(setState);
  }, [enabled]);
  return state;
}

export const ALERT_KEY = "tbld.queueAlerts";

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
          <div className="modal" role="dialog" aria-label="Sign in to play">
            <button className="icon close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            <SignInForm discord={discord} featureDiscord next={next} title="Sign in to play" onDone={() => window.location.reload()} />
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
  problem: string | null;
}

const DECK_KEY = "tbld.playDeck";
let deckList: Promise<PlayDeck[]> | null = null;

/** The user's decks for online play, loaded once per page. */
function useDecks(): PlayDeck[] | null {
  const [decks, setDecks] = useState<PlayDeck[] | null>(null);
  useEffect(() => {
    deckList ??= call("GET", "/api/play/decks").then(({ data }) => (data.decks as PlayDeck[] | undefined) ?? []);
    void deckList.then(setDecks);
  }, []);
  return decks;
}

/** A list of the user's decks to pick one from; starts on the deck used last. */
export function DeckChoice({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const decks = useDecks();
  useEffect(() => {
    if (!decks || value) return;
    let saved = "";
    try { saved = localStorage.getItem(DECK_KEY) ?? ""; } catch {}
    const usable = decks.filter((d) => !d.problem);
    const pick = usable.find((d) => d.id === saved)?.id ?? usable[0]?.id;
    if (pick) onChange(pick);
  }, [decks, value, onChange]);
  if (!decks) return <p className="muted">Loading your decks…</p>;
  if (!decks.length) return <p>You have no saved Standard decks. <a href="/build">Build one</a> to play.</p>;
  return (
    <fieldset className="deck-choice">
      <legend>Your deck</legend>
      {decks.map((d) => (
        <label key={d.id} className={d.problem ? "off" : value === d.id ? "on" : ""}>
          <input type="radio" name="deck" value={d.id} checked={value === d.id} disabled={Boolean(d.problem)}
            onChange={() => { onChange(d.id); try { localStorage.setItem(DECK_KEY, d.id); } catch {} }} />
          <span>{d.name}</span>
          {d.problem && <span className="small muted">{d.problem}</span>}
        </label>
      ))}
    </fieldset>
  );
}
