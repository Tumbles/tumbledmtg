import type { DeckList, Visibility } from "@tbld/rules";

/** A deck kept in this browser (visitors, or before the first save). */
export interface LocalDeck {
  id: string;
  name: string;
  format: string;
  visibility: Visibility;
  description: string;
  list: DeckList;
  updatedAt: string;
}

export interface LocalAutosave {
  id: string;
  localId: string | null;
  deckId: string | null;
  name: string;
  format: string;
  list: DeckList;
  createdAt: string;
}

const DECKS = "tbld.decks";
const AUTOSAVES = "tbld.autosaves";
export const LOCAL_AUTOSAVE_LIMIT = 50;

function read<T>(key: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the deck stays in memory.
  }
}

export const newLocalId = () => Math.random().toString(36).slice(2, 10);
export const localDecks = () => read<LocalDeck>(DECKS);
export const putLocalDeck = (d: LocalDeck) => write(DECKS, [d, ...localDecks().filter((x) => x.id !== d.id)]);
export const removeLocalDeck = (id: string) => write(DECKS, localDecks().filter((x) => x.id !== id));
export const localAutosaves = () => read<LocalAutosave>(AUTOSAVES);
export const addLocalAutosave = (a: LocalAutosave) => write(AUTOSAVES, [a, ...localAutosaves()].slice(0, LOCAL_AUTOSAVE_LIMIT));

/** Which deckbuilder this browser uses: "mobile" or "desktop". Unset means touch screens get the mobile one. */
const PREF_KEY = "tbld-builder";
export function builderPref(): "mobile" | "desktop" {
  try {
    const p = localStorage.getItem(PREF_KEY);
    if (p === "mobile" || p === "desktop") return p;
  } catch {}
  return window.matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop";
}
export function switchBuilder(to: "mobile" | "desktop") {
  try {
    localStorage.setItem(PREF_KEY, to);
  } catch {}
  window.location.reload();
}
