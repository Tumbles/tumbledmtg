import Link from "next/link";
import type { ReactNode } from "react";

const BAR = ["W", "U", "B", "R", "G"] as const;

/**
 * One deck as a row, for lists of decks inside a `.deck-rows-list`: keystone art fading in from the right, name, stars,
 * player, colour dots and, on the right, whatever the list offers to do with the deck.
 */
export function DeckRow({ id, name, owner, stars, colors, art, children }: {
  id: string;
  name: string;
  owner: string;
  stars: number;
  /** The deck's colour shares in WUBRG order (`deckColors`). */
  colors: readonly number[];
  /** A "row" art URL (`artUrl`). */
  art: string | null;
  children?: ReactNode;
}) {
  const shown = BAR.filter((_, i) => colors[i]! > 0);
  return (
    <div className="deck-row">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {art && <img className="deck-row-art" src={art} alt="" loading="lazy" decoding="async" />}
      <div className="deck-row-text">
        <div className="deck-row-name">
          <Link href={`/decks/${id}`}>{name}</Link>
          {stars > 0 && <span className="deck-row-stars" title={`${stars} ${stars === 1 ? "star" : "stars"}`}>{"★".repeat(Math.min(stars, 5))}</span>}
        </div>
        <div className="deck-row-by">
          <span>by {owner}</span>
          <span className="deck-row-dots" role="img" aria-label={`Colours: ${shown.join("") || "Colourless"}`}>
            {(shown.length ? shown : (["N"] as const)).map((c) => <span key={c} style={{ background: `var(--m-${c})` }} />)}
          </span>
        </div>
      </div>
      <div className="deck-row-action">{children}</div>
    </div>
  );
}
