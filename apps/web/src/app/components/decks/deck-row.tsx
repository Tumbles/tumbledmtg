import Link from "next/link";
import type { ReactNode } from "react";

import { ColorBar } from "./color-bar";

/**
 * One deck as a row, for lists of decks inside a `.deck-rows-list`: keystone art fading in from the right, name,
 * player, event and date, with the colour bar and the stars in a column on the left, and, on the right, whatever the list offers to do with the deck.
 */
export function DeckRow({ id, name, owner, origin, result, date, stars, colors, art, compact, children }: {
  id: string;
  name: string;
  /** Whoever the deck is credited to: the pilot of a list an event published, the author of one published by hand. */
  owner: string;
  /** "Tournament" or "League" for a list an event published (from the recorded event link); nothing for one published by hand. */
  origin?: "Tournament" | "League" | null;
  /** What the deck did, shown after the name of whoever played it. */
  result?: string;
  /** The date shown after the name, already formatted. */
  date?: string;
  stars: number;
  /** The deck's colour shares in WUBRG order (`deckColors`). */
  colors: readonly number[];
  /** A "row" art URL (`artUrl`). */
  art: string | null;
  /** One short line, for narrow side lists: bar, name, stars and credit side by side. */
  compact?: boolean;
  children?: ReactNode;
}) {
  if (compact) {
    return (
      <div className="deck-row compact">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {art && <Link className="deck-row-art" href={`/decks/${id}`} aria-hidden="true" tabIndex={-1}><img src={art} alt="" loading="lazy" decoding="async" /></Link>}
        <span className="deck-row-bar"><ColorBar shares={colors} /></span>
        <div className="deck-row-text">
          <Link className="deck-row-title" href={`/decks/${id}`}>{name}</Link>
          {stars > 0 && <span className="deck-row-stars" title={`${stars} ${stars === 1 ? "star" : "stars"}`}>{"★".repeat(Math.min(stars, 5))}</span>}
          <span className="deck-row-credit">{owner}</span>
        </div>
        <div className="deck-row-action">{children}</div>
      </div>
    );
  }
  return (
    <div className="deck-row">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {art && <Link className="deck-row-art" href={`/decks/${id}`} aria-hidden="true" tabIndex={-1}><img src={art} alt="" loading="lazy" decoding="async" /></Link>}
      <div className="deck-row-main">
      <span className="deck-row-lead">
        <span className="deck-row-bar"><ColorBar shares={colors} /></span>
        <span className="deck-row-stars" title={stars > 0 ? `${stars} ${stars === 1 ? "star" : "stars"}` : undefined}>{stars > 0 ? "★".repeat(Math.min(stars, 5)) : ""}</span>
      </span>
      <div className="deck-row-text">
        <div className="deck-row-name">
          <Link href={`/decks/${id}`}>{name}</Link>
        </div>
        <div className="deck-row-by">
          <span>{owner}</span>
          {result && <><span aria-hidden>·</span><span className="deck-row-result">{result}</span></>}
          {origin && <span className="deck-row-origin">{origin}</span>}
          {date && <span>{date}</span>}
        </div>
      </div>
      </div>
      <div className="deck-row-action">{children}</div>
    </div>
  );
}
