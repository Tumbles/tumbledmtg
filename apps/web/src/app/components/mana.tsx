/** Positions in public/mana-icons.png, the sprite sheet the game client draws its mana symbols from (80x80 cells). */
const SHEET = { w: 494, h: 984, cell: 80 };
const POS: Record<string, [number, number]> = {
  B: [166, 2], R: [330, 2], C: [248, 2], U: [330, 84], G: [166, 84], W: [412, 84], S: [412, 2],
  "2B": [166, 494], "2G": [248, 494], "2R": [330, 494], "2U": [412, 494], "2W": [166, 576],
  BG: [166, 166], BR: [248, 166], GU: [166, 248], GW: [248, 248], RG: [166, 330], RW: [248, 330],
  UB: [330, 330], UR: [412, 330], WB: [330, 412], WU: [412, 412],
  P: [166, 822], PU: [330, 248], PW: [412, 248], PR: [412, 166], PG: [330, 166], PB: [248, 84],
  0: [2, 2], 1: [84, 2], 2: [2, 84], 3: [84, 84], 4: [2, 166], 5: [84, 166], 6: [2, 248], 7: [84, 248], 8: [2, 330], 9: [84, 330],
  10: [2, 412], 11: [84, 412], 12: [2, 494], 13: [84, 494], 14: [2, 576], 15: [84, 576], 16: [2, 658], 17: [84, 658],
  18: [166, 658], 19: [248, 658], 20: [330, 658], X: [248, 576], Y: [330, 576], Z: [412, 576],
};
const SIZE = 18;

/** The sheet key for one symbol (the text between the braces), or null when the sheet has no picture for it. */
function sheetKey(raw: string): string | null {
  const s = raw.toUpperCase().replace(/\/\//g, "/");
  if (POS[s]) return s;
  const [a, b] = s.split("/");
  if (!b) return null;
  if ((b === "P" || a === "H") && "WUBRG".includes(b === "P" ? a! : b)) return "P" + (b === "P" ? a : b);
  if (a === "2" && "WUBRG".includes(b)) return "2" + b;
  if (POS[a! + b]) return a! + b;
  if (POS[b + a!]) return b + a!;
  return null;
}

const COLOUR = new Set(["W", "U", "B", "R", "G"]);

function symbol(raw: string): { cls: string; label: string; style?: { background: string } } {
  const s = raw.toUpperCase();
  const parts = s.split("/");
  if (parts.length === 2 && COLOUR.has(parts[0]!) && COLOUR.has(parts[1]!)) {
    return { cls: "ms", label: "", style: { background: `linear-gradient(135deg, var(--m-${parts[0]}) 50%, var(--m-${parts[1]}) 50%)` } };
  }
  if (parts.length === 2 && COLOUR.has(parts[0]!)) return { cls: `ms m-${parts[0]}`, label: parts[1]! };
  if (COLOUR.has(s)) return { cls: `ms m-${s}`, label: s };
  return { cls: "ms m-n", label: s };
}

/** A mana cost ("{2}{W}{U/B}") as symbols. */
export function Mana({ cost }: { cost: string }) {
  const syms = [...cost.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
  if (!syms.length) return null;
  return (
    <span className="mana" aria-label={cost}>
      {syms.map((s, i) => {
        const key = sheetKey(s);
        if (key) {
          const [x, y] = POS[key]!;
          const k = SIZE / SHEET.cell;
          return <span key={i} className="ms-img" role="img" aria-label={s} style={{ width: SIZE, height: SIZE, backgroundImage: "url(/mana-icons.png)", backgroundSize: `${SHEET.w * k}px ${SHEET.h * k}px`, backgroundPosition: `-${x * k}px -${y * k}px` }} />;
        }
        const { cls, label, style } = symbol(s);
        return <span key={i} className={cls} style={style}>{label}</span>;
      })}
    </span>
  );
}
