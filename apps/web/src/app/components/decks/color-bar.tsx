const BAR = ["W", "U", "B", "R", "G"] as const;

/** The deck's colours as a bar: each colour's share of the deck's coloured cards (`deckColors`, WUBRG order). */
export function ColorBar({ shares }: { shares: readonly number[] }) {
  const label = shares.some((x) => x > 0) ? BAR.filter((_, i) => shares[i]! > 0).join("") : "Colourless";
  return (
    <span className="color-bar" role="img" aria-label={`Colours: ${label}`}>
      {BAR.map((c, i) => (shares[i]! > 0 ? <span key={c} style={{ flexGrow: shares[i], background: `var(--m-${c})` }} /> : null))}
    </span>
  );
}
