import type { FieldKey, Node, Op, OrderKey, ParsedQuery } from "./ast";

const KEYS: Record<string, FieldKey | "order" | "dir"> = {
  name: "name", n: "name", card: "name", title: "title",
  o: "text", oracle: "text", text: "text",
  t: "type", type: "type",
  c: "color", color: "color", colour: "color",
  mv: "mv", cmc: "mv", manavalue: "mv",
  pow: "pow", power: "pow",
  tou: "tou", toughness: "tou",
  r: "rarity", rarity: "rarity",
  is: "is", tag: "is",
  order: "order", sort: "order",
  dir: "dir", direction: "dir",
};

const ORDERS: Record<string, OrderKey> = {
  name: "name", mv: "mv", cmc: "mv", manavalue: "mv", color: "color", colour: "color", c: "color",
  rarity: "rarity", pow: "pow", power: "pow", tou: "tou", toughness: "tou",
};

const OPS: Op[] = ["!=", "<=", ">=", ":", "=", "<", ">"];
const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);

class Parser {
  i = 0;
  warnings: string[] = [];
  order: OrderKey = "default";
  dir: "asc" | "desc" = "asc";

  constructor(private readonly s: string) {}

  private skipWs() {
    while (this.i < this.s.length && isSpace(this.s[this.i])) this.i++;
  }

  private atOr(): boolean {
    return /^or(?=[\s(]|$)/i.test(this.s.slice(this.i, this.i + 3));
  }

  parseOr(): Node | null {
    const parts: Node[] = [];
    const first = this.parseAnd();
    if (first) parts.push(first);
    for (;;) {
      this.skipWs();
      if (!this.atOr()) break;
      this.i += 2;
      const next = this.parseAnd();
      if (next) parts.push(next);
    }
    if (parts.length === 0) return null;
    return parts.length === 1 ? parts[0]! : { type: "or", children: parts };
  }

  private parseAnd(): Node | null {
    const parts: Node[] = [];
    for (;;) {
      this.skipWs();
      if (this.i >= this.s.length || this.s[this.i] === ")" || this.atOr()) break;
      const node = this.parseUnary();
      if (node) parts.push(node);
    }
    if (parts.length === 0) return null;
    return parts.length === 1 ? parts[0]! : { type: "and", children: parts };
  }

  private parseUnary(): Node | null {
    const ch = this.s[this.i];
    if (ch === "-" && !isSpace(this.s[this.i + 1]) && this.s[this.i + 1] !== ")") {
      this.i++;
      const child = this.parseUnary();
      if (!child) return null;
      return negate(child);
    }
    if (ch === "(") {
      this.i++;
      const node = this.parseOr();
      this.skipWs();
      if (this.s[this.i] === ")") this.i++;
      return node;
    }
    if (ch === "!" && (this.s[this.i + 1] === '"' || this.s[this.i + 1] === "'")) {
      this.i++;
      return { type: "exact", value: this.readQuoted() };
    }
    if (ch === "!") {
      this.i++;
      return { type: "exact", value: this.readBare() };
    }
    return this.parseTerm();
  }

  private readQuoted(): string {
    const q = this.s[this.i]!;
    const end = this.s.indexOf(q, this.i + 1);
    const value = end === -1 ? this.s.slice(this.i + 1) : this.s.slice(this.i + 1, end);
    this.i = end === -1 ? this.s.length : end + 1;
    return value;
  }

  private readBare(): string {
    const start = this.i;
    while (this.i < this.s.length && !isSpace(this.s[this.i]) && this.s[this.i] !== ")") this.i++;
    return this.s.slice(start, this.i);
  }

  private parseTerm(): Node | null {
    const rest = this.s.slice(this.i);
    const keyMatch = /^[A-Za-z_]+/.exec(rest);
    if (keyMatch) {
      const after = rest.slice(keyMatch[0].length);
      const op = OPS.find((o) => after.startsWith(o));
      if (op) {
        const key = keyMatch[0].toLowerCase();
        this.i += keyMatch[0].length + op.length;
        return this.finishTerm(key, op);
      }
    }
    if (this.s[this.i] === '"' || (this.s[this.i] === "'" && this.s.indexOf("'", this.i + 1) !== -1)) {
      return { type: "word", value: this.readQuoted() };
    }
    const word = this.readBare();
    return word ? { type: "word", value: word } : null;
  }

  private finishTerm(rawKey: string, op: Op): Node | null {
    let value: string;
    let list: string[] | undefined;
    const ch = this.s[this.i];
    let quoted = false;
    if (ch === '"' || (ch === "'" && this.s.indexOf("'", this.i + 1) !== -1)) {
      value = this.readQuoted();
      quoted = true;
    } else if (ch === "(") {
      let depth = 0;
      const start = this.i;
      while (this.i < this.s.length) {
        if (this.s[this.i] === "(") depth++;
        if (this.s[this.i] === ")" && --depth === 0) break;
        this.i++;
      }
      value = this.s.slice(start + 1, this.i);
      if (this.i < this.s.length) this.i++;
      list = splitList(value);
    } else {
      value = this.readBare();
    }

    const key = KEYS[rawKey];
    if (!key) {
      this.warnings.push(`Unknown search key "${rawKey}"`);
      return null;
    }
    if (value === "") {
      // text:"" is what the Text button leaves for typing into, so it is not a mistake
      if (!(quoted && key === "text")) this.warnings.push(`"${rawKey}" needs a value`);
      return null;
    }
    if (key === "order") {
      const o = ORDERS[value.toLowerCase()];
      if (o) this.order = o;
      else this.warnings.push(`Unknown order "${value}"`);
      return null;
    }
    if (key === "dir") {
      const d = value.toLowerCase();
      if (d === "asc" || d === "desc") this.dir = d;
      else this.warnings.push(`dir must be asc or desc`);
      return null;
    }

    if (key === "text") {
      // Old site forms: o:a,b and o:(a,b) need every word; o:"a,b" is the phrase "a b".
      if (!quoted && !list && value.includes(",")) list = splitList(value);
      if (quoted && !/\s/.test(value) && value.includes(",")) value = value.replace(/,/g, " ");
    }
    if (key === "color") {
      // Old site forms: c:+wu = at most, c:=wu = exactly.
      if (value.startsWith("+")) return { type: "term", key, op: "<=", value: value.slice(1) };
      if (value.startsWith("=")) return { type: "term", key, op: "=", value: value.slice(1) };
    }
    return list && list.length ? { type: "term", key, op, value, list } : { type: "term", key, op, value };
  }
}

function splitList(v: string): string[] {
  return v.split(",").map((x) => x.trim()).filter(Boolean);
}

/** `-c:wu` keeps its old-site meaning: none of those colours. Everything else is plain negation. */
function negate(child: Node): Node {
  if (child.type === "term" && child.key === "color" && child.op === ":" && /^[wubrg]{2,}$/i.test(child.value)) {
    return {
      type: "not",
      child: {
        type: "or",
        children: [...child.value].map((c) => ({ type: "term", key: "color", op: ":", value: c }) as Node),
      },
    };
  }
  return { type: "not", child };
}

export function parseQuery(query: string): ParsedQuery {
  const p = new Parser(query);
  const root = p.parseOr();
  // A stray ")" ends parseOr early; keep going so the rest of the query still applies.
  const parts: Node[] = root ? [root] : [];
  while (p.i < query.length) {
    p.i++;
    const more = p.parseOr();
    if (more) parts.push(more);
  }
  const merged: Node | null = parts.length === 0 ? null : parts.length === 1 ? parts[0]! : { type: "and", children: parts };
  return { root: merged, order: p.order, dir: p.dir, warnings: p.warnings };
}
