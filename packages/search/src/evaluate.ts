import type { Node, Op } from "./ast";
import { bitCount, maskOf, normRarity, playableIn, RARITIES, toNumber, type IndexedCard } from "./index-cards";
import type { Color } from "@tbld/cards";

const COLOR_NAMES: Record<string, Color> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
type Compiled = (c: IndexedCard) => boolean;

/** Returns null when the value isn't a colour set. */
function parseColorSet(v: string): { mask: number; kind: "set" | "colorless" | "multi" } | null {
  const x = v.trim().toLowerCase();
  if (x === "c" || x === "colorless" || x === "colourless") return { mask: 0, kind: "colorless" };
  if (x === "m" || x === "multicolor" || x === "multicolour" || x === "multi") return { mask: 0, kind: "multi" };
  const named = COLOR_NAMES[x];
  if (named) return { mask: maskOf([named]), kind: "set" };
  if (!/^[wubrg]+$/.test(x)) return null;
  return { mask: maskOf([...x].map((ch) => ch.toUpperCase() as Color)), kind: "set" };
}

function compare(a: number, op: Op, b: number): boolean {
  switch (op) {
    case ":": case "=": return a === b;
    case "!=": return a !== b;
    case "<": return a < b;
    case "<=": return a <= b;
    case ">": return a > b;
    case ">=": return a >= b;
  }
}

export interface Warn { (msg: string): void }

function numberOf(value: string, c: IndexedCard): number | null {
  const v = value.toLowerCase();
  if (v === "mv" || v === "cmc") return c.mv;
  if (v === "pow" || v === "power") return c.pow;
  if (v === "tou" || v === "toughness") return c.tou;
  return toNumber(value);
}

/** `deckTitle` is given by the deck search, where plain words and title: mean the deck's title; card searches leave it out and title: means the card's name. */
export function compile(node: Node, warn: Warn, allTags: ReadonlySet<string> = new Set(), deckTitle?: () => string): Compiled {
  switch (node.type) {
    case "and": {
      const kids = node.children.map((n) => compile(n, warn, allTags, deckTitle));
      return (c) => kids.every((k) => k(c));
    }
    case "or": {
      const kids = node.children.map((n) => compile(n, warn, allTags, deckTitle));
      return (c) => kids.some((k) => k(c));
    }
    case "not": {
      const kid = compile(node.child, warn, allTags, deckTitle);
      return (c) => !kid(c);
    }
    // A plain word is a card name; in the deck search it is the deck's title
    case "word":
      return deckTitle ? titleContains(deckTitle, node.value) : nameContains(node.value);
    case "exact": {
      const v = node.value.toLowerCase();
      return (c) => c.names.includes(v);
    }
    case "term":
      return compileTerm(node, warn, allTags, deckTitle);
  }
}

function titleContains(deckTitle: () => string, value: string): Compiled {
  const v = value.toLowerCase();
  return () => deckTitle().toLowerCase().includes(v);
}

function nameContains(value: string): Compiled {
  const v = value.toLowerCase();
  return (c) => c.names.some((n) => n.includes(v));
}

/** Every needle appears in the card text; `~` stands for the card's own name. */
function textMatch(values: string[]): Compiled {
  const needles = values.map((s) => s.toLowerCase().replace(/\s+/g, " "));
  return (c) => needles.every((n) => c.textLc.includes(n.replaceAll("~", c.nameLc)));
}

function compileTerm(node: Extract<Node, { type: "term" }>, warn: Warn, allTags: ReadonlySet<string>, deckTitle?: () => string): Compiled {
  const { key, op, value } = node;
  const ignore = (why: string): Compiled => {
    warn(why);
    return () => true;
  };
  switch (key) {
    case "title":
      if (deckTitle) {
        const v = value.toLowerCase();
        if (op === ":") return titleContains(deckTitle, v);
        if (op === "=") return () => deckTitle().toLowerCase() === v;
        if (op === "!=") return () => deckTitle().toLowerCase() !== v;
        return ignore(`title does not support "${op}"`);
      }
    // Without a deck, title: is another way to write name:
    case "name": {
      const v = value.toLowerCase();
      if (op === ":") return nameContains(v);
      if (op === "=") return (c) => c.names.includes(v);
      if (op === "!=") return (c) => !c.names.includes(v);
      return ignore(`name does not support "${op}"`);
    }
    case "text":
      return textMatch(node.list ?? [value]);
    case "type": {
      const v = value.toLowerCase();
      if (op !== ":" && op !== "=") return ignore(`t does not support "${op}"`);
      return (c) => c.typeLc.includes(v);
    }
    case "color": {
      const set = parseColorSet(value);
      if (!set) return ignore(`"${value}" is not a colour`);
      const q = set.mask;
      if (set.kind === "colorless") {
        if (op === "!=") return (c) => c.mask !== 0;
        if (op === ":" || op === "=" || op === "<=") return (c) => c.mask === 0;
        return ignore(`c${op}c is not supported`);
      }
      if (set.kind === "multi") {
        if (op === "!=") return (c) => bitCount(c.mask) < 2;
        return (c) => bitCount(c.mask) >= 2;
      }
      switch (op) {
        case ":": case ">=": return (c) => (c.mask & q) === q;
        case "=": return (c) => c.mask === q;
        case "!=": return (c) => c.mask !== q;
        case "<=": return (c) => playableIn(c, q);
        case "<": return (c) => playableIn(c, q) && c.mask !== q;
        case ">": return (c) => (c.mask & q) === q && c.mask !== q;
      }
      return () => true;
    }
    case "mv":
    case "pow":
    case "tou": {
      if (!/^(mv|cmc|pow|power|tou|toughness|\*|-?\d+(\.\d+)?)$/i.test(value)) {
        return ignore(`"${value}" is not a number`);
      }
      const field = key;
      return (c) => {
        const a = field === "mv" ? c.mv : field === "pow" ? c.pow : c.tou;
        const b = numberOf(value, c);
        return a !== null && b !== null && compare(a, op, b);
      };
    }
    case "rarity": {
      const v = normRarity(value);
      const rank = RARITIES.indexOf(v as (typeof RARITIES)[number]);
      return (c) => {
        if (op === ":" || op === "=") return c.rarity === v;
        if (op === "!=") return c.rarity !== v;
        if (rank === -1 || c.rarityRank === -1) return false;
        return compare(c.rarityRank, op, rank);
      };
    }
    case "is": {
      const v = value.toLowerCase();
      if (op !== ":" && op !== "=") return ignore(`is does not support "${op}"`);
      if (v === "online") return (c) => c.card.status === "implemented";
      // An exact tag name matches only itself; otherwise match by prefix (is:plusco -> PLUSCOUNTER).
      if (allTags.has(v) || !v) return (c) => c.tags.has(v);
      const hits = [...allTags].filter((t) => t.startsWith(v));
      if (hits.length === 0) return (c) => c.tags.has(v);
      return (c) => hits.some((t) => c.tags.has(t));
    }
  }
}
