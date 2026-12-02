"use client";
import { useSyncExternalStore, type ReactNode } from "react";

const KEY = "tbld-deck-view";
const subs = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) === "stacks" ? "stacks" : "list";
  } catch {
    return "list";
  }
};

/** Switches between the List and Stacks views of a deck; the choice is remembered in this browser. Both views are rendered by the server. */
export function DeckViewToggle({ list, stacks }: { list: ReactNode; stacks: ReactNode }) {
  const mode = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    read,
    () => "list",
  );
  const set = (m: "list" | "stacks") => {
    try {
      localStorage.setItem(KEY, m);
    } catch {}
    subs.forEach((f) => f());
  };
  return (
    <>
      <div className="view-toggle" role="group" aria-label="Deck view">
        <button type="button" className={mode === "list" ? "secondary active" : "secondary"} onClick={() => set("list")}>List</button>
        <button type="button" className={mode === "stacks" ? "secondary active" : "secondary"} onClick={() => set("stacks")}>Stacks</button>
      </div>
      {mode === "list" ? list : stacks}
    </>
  );
}
