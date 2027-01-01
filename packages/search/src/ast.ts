export type Op = ":" | "=" | "!=" | "<" | "<=" | ">" | ">=";

export type FieldKey = "name" | "title" | "text" | "type" | "color" | "mv" | "pow" | "tou" | "rarity" | "is";

export type Node =
  | { type: "and"; children: Node[] }
  | { type: "or"; children: Node[] }
  | { type: "not"; child: Node }
  /** Bare word or quoted phrase: matches the card name (the deck title in the deck search). */
  | { type: "word"; value: string }
  /** !"Exact Name" */
  | { type: "exact"; value: string }
  | { type: "term"; key: FieldKey; op: Op; value: string; list?: string[] };

export type OrderKey = "default" | "name" | "mv" | "color" | "rarity" | "pow" | "tou";

export interface ParsedQuery {
  root: Node | null;
  order: OrderKey;
  dir: "asc" | "desc";
  /** Problems found in the query. Offending terms are ignored, not fatal. */
  warnings: string[];
}
