"use client";
import { useEffect, useRef } from "react";

/**
 * The card names in a deck header's "old versions" and "not in pool" lists. While a name is hovered or focused, the card is
 * raised in the stacks as hovering it there does: the first copy in each stack that has it.
 */
export function PoolCardList({ names }: { names: string[] }) {
  const raised = useRef<Element[]>([]);
  const lower = () => {
    raised.current.forEach((el) => el.classList.remove("raised"));
    raised.current = [];
  };
  const raise = (name: string) => {
    lower();
    raised.current = [...document.querySelectorAll(".stack-cards")].flatMap((stack) => [...stack.querySelectorAll<HTMLElement>(".stack-card")].find((el) => el.title === name) ?? []);
    raised.current.forEach((el) => el.classList.add("raised"));
  };
  useEffect(() => lower, []);
  return (
    <>
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 && ", "}
          <span className="pool-name" tabIndex={0} onMouseEnter={() => raise(n)} onMouseLeave={lower} onFocus={() => raise(n)} onBlur={lower}>{n}</span>
        </span>
      ))}
    </>
  );
}
