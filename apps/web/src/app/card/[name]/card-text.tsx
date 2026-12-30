/** Rules text with energy (E, EE, {E}) drawn as its symbol. */
export function CardText({ text }: { text: string }) {
  const parts = text.split(/(\{E\}|(?<![\p{L}\p{N}_'’{/+-])E+(?![\p{L}\p{N}_'’}/+-]))/u);
  return parts.map((p, i) => i % 2 === 0 ? p : Array.from({ length: p === "{E}" ? 1 : p.length }, (_, j) =>
    <span key={`${i}-${j}`} className="energy" role="img" aria-label="E" />));
}
