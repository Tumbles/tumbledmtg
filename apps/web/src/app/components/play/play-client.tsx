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

// ── Actions ──────────────────────────────────────────────────────────────

export async function call(method: string, url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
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
            <SignInForm discord={discord} next={next} title="Sign in to play" onDone={() => window.location.reload()} />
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

// ── Deck choice, shared by every play button ─────────────────────────────

interface PlayDeck {
  id: string;
  name: string;
  format: string;
  problem: string | null;
}

const DECK_KEY = "tbld.playDeck";
const DeckContext = createContext<{ deckId: string; decks: PlayDeck[] | null; setDeckId: (id: string) => void }>({ deckId: "", decks: null, setDeckId: () => {} });

export function DeckProvider({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const [decks, setDecks] = useState<PlayDeck[] | null>(null);
  const [deckId, setDeckIdState] = useState("");
  useEffect(() => {
    if (!signedIn) return;
    void call("GET", "/api/play/decks").then(({ data }) => {
      const list = (data.decks as PlayDeck[] | undefined) ?? [];
      setDecks(list);
      let saved = "";
      try { saved = localStorage.getItem(DECK_KEY) ?? ""; } catch {}
      const usable = list.filter((d) => !d.problem);
      setDeckIdState(usable.find((d) => d.id === saved)?.id ?? usable[0]?.id ?? "");
    });
  }, [signedIn]);
  const setDeckId = (id: string) => {
    setDeckIdState(id);
    try { localStorage.setItem(DECK_KEY, id); } catch {}
  };
  return <DeckContext.Provider value={{ deckId, decks, setDeckId }}>{children}</DeckContext.Provider>;
}

export const useDeck = () => useContext(DeckContext);

export function DeckPicker() {
  const { deckId, decks, setDeckId } = useDeck();
  const { signedIn } = useContext(SignInContext);
  if (!signedIn) return <label className="deck-picker">Your deck <select disabled><option>Sign in to choose a deck</option></select></label>;
  if (decks && !decks.length) return <p className="deck-picker">You have no saved Standard decks. <a href="/build">Build one</a> to play.</p>;
  return (
    <label className="deck-picker">
      Your deck
      <select value={deckId} onChange={(e) => setDeckId(e.target.value)} disabled={!decks}>
        {!decks && <option>Loading…</option>}
        {decks?.map((d) => (
          <option key={d.id} value={d.id} disabled={Boolean(d.problem)}>
            {d.name}{d.problem ? ` (${d.problem.toLowerCase()})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
