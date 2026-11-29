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
        const { cls, label, style } = symbol(s);
        return <span key={i} className={cls} style={style}>{label}</span>;
      })}
    </span>
  );
}
