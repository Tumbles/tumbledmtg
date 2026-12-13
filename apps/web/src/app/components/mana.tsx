/** Mana symbols drawn as the game client draws them (index.html of the game server): a coloured circle with a sun, drop, skull, flame, tree or diamond. */
const GLYPH: Record<string, string> = {
  W: '<circle cx="50" cy="50" r="15"/><path d="M50 8v16M50 76v16M8 50h16M76 50h16M20 20l11 11M69 69l11 11M80 20L69 31M31 69L20 80" stroke="#161616" stroke-width="8" stroke-linecap="round"/>',
  U: '<path d="M50 10C50 10 26 42 26 60a24 24 0 0 0 48 0C74 42 50 10 50 10z"/>',
  B: '<path d="M50 14C32 14 22 27 22 42c0 10 5 17 12 21v13h32V63c7-4 12-11 12-21 0-15-10-28-28-28z"/><circle class="cut" cx="38" cy="45" r="7"/><circle class="cut" cx="62" cy="45" r="7"/><path class="cut" d="M50 52l-5 10h10z"/>',
  R: '<path d="M52 8C56 26 76 38 76 60a26 26 0 0 1-52 0c0-12 6-19 12-26 1 8 4 12 9 14C42 34 44 20 52 8z"/>',
  G: '<circle cx="50" cy="30" r="17"/><circle cx="31" cy="54" r="17"/><circle cx="69" cy="54" r="17"/><path d="M44 50h12v38H44z"/>',
  C: '<path d="M50 14L77 50 50 86 23 50z" fill="none" stroke="#161616" stroke-width="9" stroke-linejoin="round"/>',
};
const COLOUR: Record<string, string> = { W: "#f6f1d6", U: "#a9d8f3", B: "#c3b8b5", R: "#f3a68c", G: "#9fd3ad", C: "#cfc8c4" };
const GENERIC = "#cfc8c4";

function Symbol({ tok }: { tok: string }) {
  const t = tok.toUpperCase();
  const label = `{${tok}}`;
  if (GLYPH[t]) {
    return <span className={`ms ms-${t}`} role="img" aria-label={label}><svg viewBox="0 0 100 100" aria-hidden="true" dangerouslySetInnerHTML={{ __html: GLYPH[t]! }} /></span>;
  }
  const parts = t.split("/");
  if (parts.length === 2 && parts[1] === "P") {
    const colour = COLOUR[parts[0]!];
    return <span className="ms ms-phy" role="img" aria-label={label} style={{ background: colour ?? GENERIC }}>{"\u03A6"}</span>;
  }
  if (parts.length === 2) {
    return <span className="ms ms-hyb" role="img" aria-label={label} style={{ ["--h1" as string]: COLOUR[parts[0]!] ?? GENERIC, ["--h2" as string]: COLOUR[parts[1]!] ?? GENERIC }}>{t}</span>;
  }
  return <span className="ms ms-gen" role="img" aria-label={label}>{t}</span>;
}

/** A mana cost ("{2}{W}{U/B}") as symbols. */
export function Mana({ cost }: { cost: string }) {
  const syms = [...cost.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
  if (!syms.length) return null;
  return (
    <span className="mana" aria-label={cost}>
      {syms.map((s, i) => <Symbol key={i} tok={s} />)}
    </span>
  );
}
