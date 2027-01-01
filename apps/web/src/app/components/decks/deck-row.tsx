import Link from "next/link";
import type { ReactNode } from "react";

import { ColorBar } from "./color-bar";

/**
 * One deck as a row, for lists of decks inside a `.deck-rows-list`: keystone art fading in from the right, name, stars,
 * player, colour dots and, on the right, whatever the list offers to do with the deck.
 */
export function DeckRow({ id, name, owner, result, date, stars, colors, art, children }: {
  id: string;
  name: string;
  /** Whoever the deck is credited to: the pilot of a list an event published, the author of one published by hand. */
  owner: string;
  /** What the deck did, shown before the name of whoever played it. */
  result?: string;
  /** The date shown after the name, already formatted. */
  date?: string;
  stars: number;
  /** The deck's colour shares in WUBRG order (`deckColors`). */
  colors: readonly number[];
  /** A "row" art URL (`artUrl`). */
  art: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="deck-row">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {art && <img className="deck-row-art" src={art} alt="" loading="lazy" decoding="async" />}
      <span className="deck-row-bar"><ColorBar shares={colors} /></span>
      <div className="deck-row-text">
        <div className="deck-row-name">
          <Link href={`/decks/${id}`}>{name}</Link>
          {stars > 0 && <span className="deck-row-stars" title={`${stars} ${stars === 1 ? "star" : "stars"}`}>{"★".repeat(Math.min(stars, 5))}</span>}
        </div>
        <div className="deck-row-by">
          {result && <><span className="deck-row-result">{result}</span><span aria-hidden>·</span></>}
          <span>{owner}</span>
          {date && <span>{date}</span>}
        </div>
      </div>
      <div className="deck-row-action">{children}</div>
    </div>
  );
}
