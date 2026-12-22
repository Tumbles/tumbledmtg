import { cardsFileSchema, type CardFace, type OnlineStatus, type SiteCard } from "./schema";

/**
 * Turns the card pool that TBLD_forge keeps (`forge-gui/res/tbld/pool/cards.txt` and `tokens.txt`, written by
 * `TbldPool import`) into `cards.json`. Pure: the picture hashes and the verify result are passed in.
 */

export interface PoolEntry {
  name: string;
  f: Record<string, string>;
}

/** `[name]` sections of `key=value` lines; `\n` is a line break and `\\` a backslash. */
export function parsePool(text: string): PoolEntry[] {
  const out: PoolEntry[] = [];
  let cur: PoolEntry | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("#") || !line.trim()) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      cur = { name: line.slice(1, -1), f: {} };
      out.push(cur);
    } else if (cur) {
      const eq = line.indexOf("=");
      cur.f[line.slice(0, eq)] = line.slice(eq + 1).replace(/\\(.)/g, (_m, c: string) => (c === "n" ? "\n" : c));
    }
  }
  return out;
}

/** Lines of `TbldPool verify --list ""` (`kind<TAB>name`) as a status per card name. */
export function parseVerify(output: string): Map<string, OnlineStatus> {
  const out = new Map<string, OnlineStatus>();
  for (const line of output.split(/\r?\n/)) {
    const m = line.match(/^(implemented|scripted|placeholder|blocked)[a-z-]*\t(.+)$/);
    if (m) out.set(m[2]!.trim(), m[1] as OnlineStatus);
  }
  return out;
}

/** `1R` → `{1}{R}`, `2R/WR/W` → `{2}{R/W}{R/W}`, and each half of `3G // 3U` the same. Throws on anything else. */
export function costToSite(cost: string): string {
  return cost
    .split(/\s*\/\/\s*/)
    .map((half) => {
      const symbols = half.match(/\d+(?:\/[A-Z])?|[A-Z](?:\/[A-Z])*/g) ?? [];
      if (symbols.join("") !== half) throw new Error(`unreadable mana cost "${cost}"`);
      return symbols.map((s) => `{${s}}`).join("");
    })
    .join(" // ");
}

function symbolValue(symbol: string): number {
  if (/^\d+(\/[A-Z])?$/.test(symbol)) return parseInt(symbol, 10);
  return symbol === "X" ? 0 : 1;
}

/** Split cards add their halves; an adventure card has the mana value of its creature half. */
export function manaValue(siteCost: string, typeLine: string): number {
  const halves = siteCost.split(" // ").map((h) => [...h.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + symbolValue(m[1]!), 0));
  return /adventure/i.test(typeLine) ? (halves[0] ?? 0) : halves.reduce((a, b) => a + b, 0);
}

/** The front name and back side cost ("{3}{B}") in a game card file, or null if its back can't be cast. */
export function backCostOf(script: string): [name: string, cost: string] | null {
  if (!/^AlternateMode:Modal\s*$/m.test(script)) return null;
  const [front, back] = script.split(/^ALTERNATE\s*$/m);
  const name = front!.match(/^Name:(.+)$/m)?.[1]!.trim();
  const cost = back?.match(/^ManaCost:(.+)$/m)?.[1]!.trim();
  return name && cost && cost !== "no cost" ? [name, cost.split(/\s+/).map((s) => `{${s}}`).join("")] : null;
}

const SUPERTYPES = new Set(["Basic", "Legendary", "Snow", "World", "Ongoing", "Elite", "Host"]);
/** Typos in Brett's card files that break type searches and deck rules. Reported by the export. */
const TYPE_FIXES: Record<string, string> = { Legnedary: "Legendary", Enhantment: "Enchantment", sorcery: "Sorcery" };
const RARITY_FIXES: Record<string, string> = { rar: "rare", uncon: "uncommon", rarity: "" };

export function fixType(type: string): string {
  return type.replace(/[A-Za-z]+/g, (w) => TYPE_FIXES[w] ?? w);
}

export interface ParsedType {
  typeLine: string;
  supertypes: string[];
  types: string[];
  subtypes: string[];
}

/** `Legendary Creature - Elf // Sorcery - Adventure`: halves are merged, the dash becomes an em dash. */
export function parseType(raw: string): ParsedType {
  const typeLine = fixType(raw).replace(/ - /g, " — ");
  const supertypes = new Set<string>();
  const types = new Set<string>();
  const subtypes = new Set<string>();
  for (const half of typeLine.split(/\s*\/\/\s*/)) {
    const [left = "", right = ""] = half.split(" — ");
    for (const w of left.split(/\s+/).filter(Boolean)) (SUPERTYPES.has(w) ? supertypes : types).add(w);
    for (const w of right.split(/\s+/).filter(Boolean)) subtypes.add(w);
  }
  return { typeLine, supertypes: [...supertypes], types: [...types], subtypes: [...subtypes] };
}

const WUBRG = ["W", "U", "B", "R", "G"] as const;
/** The colour field lists the colours as letters; M (multicoloured), H (hybrid or any) and C (colourless) are markers. */
export function colorsOf(field: string): SiteCard["colors"] {
  return WUBRG.filter((c) => field.includes(c));
}

export interface PictureRef {
  picture: string;
  pictureFile: string;
}

export interface PoolInput {
  cards: PoolEntry[];
  tokens: PoolEntry[];
  /** Verify result per card name. A card that isn't listed counts as a placeholder. */
  status: ReadonlyMap<string, OnlineStatus>;
  /** The picture stored as `file` (a name like `TBLD Atog.jpg`), or null if there is none. */
  picture: (file: string) => PictureRef | null;
  generatedAt: string;
}

export interface PoolOutput {
  file: ReturnType<typeof cardsFileSchema.parse>;
  warnings: string[];
}

const BASIC = /^(Plains|Island|Swamp|Mountain|Forest|Wastes)(\d*)$/;
const pics = (name: string) => `TBLD ${name}.jpg`;
const faceSplit = (s: string) => s.split(/\s*\/\/\s*/);

function face(name: string, cost: string, type: string, pt: string, text: string, pic: PictureRef | null): CardFace {
  const [power, toughness] = ptOf(pt);
  return { name, cost, typeLine: fixType(type).replace(/ - /g, " — "), power, toughness, text, picture: pic?.picture ?? null, pictureFile: pic?.pictureFile ?? null };
}

function ptOf(pt: string): [string | null, string | null] {
  const i = pt.indexOf("/");
  return i < 0 ? [null, null] : [pt.slice(0, i), pt.slice(i + 1)];
}

export function buildCards(input: PoolInput): PoolOutput {
  const warnings: string[] = [];
  const tokens = new Map(input.tokens.map((t) => [t.name, t]));
  const tokenNames = new Map<string, Set<string>>();
  const tokenFaces = new Map<string, Map<string, CardFace>>();
  for (const t of input.tokens) {
    const shown = t.name.replace(/\d+$/, "");
    for (const owner of (t.f.related ?? "").split("|").filter(Boolean)) {
      tokenNames.set(owner, (tokenNames.get(owner) ?? new Set()).add(shown));
      const faces = tokenFaces.get(owner) ?? new Map<string, CardFace>();
      // Variants of one token (Goblin1, Goblin2) show once
      if (!faces.has(shown)) faces.set(shown, face(shown, "", t.f.type ?? "", t.f.pt ?? "", t.f.text ?? "", input.picture(pics(t.name))));
      tokenFaces.set(owner, faces);
    }
  }

  const out: SiteCard[] = [];
  const basics = new Map<string, { version: number; entry: PoolEntry }[]>();

  for (const e of input.cards) {
    const basic = e.f.rarity === "Basic" ? e.name.match(BASIC) : null;
    if (basic) {
      const list = basics.get(basic[1]!) ?? [];
      list.push({ version: basic[2] ? Number(basic[2]) : 1, entry: e });
      basics.set(basic[1]!, list);
      continue;
    }
    try {
      out.push(buildCard(e));
    } catch (err) {
      warnings.push(`${e.name}: ${(err as Error).message}`);
    }
  }

  function buildCard(e: PoolEntry): SiteCard {
    const f = e.f;
    const type = parseType(f.type ?? "");
    if (!type.types.length) warnings.push(`${e.name}: no card type`);
    const rarityRaw = (f.rarity ?? "").trim().toLowerCase();
    const rarity = rarityRaw in RARITY_FIXES ? RARITY_FIXES[rarityRaw]! : rarityRaw;
    if (!rarity || rarityRaw !== rarity) warnings.push(`${e.name}: rarity "${f.rarity ?? ""}" in the pool`);
    if (type.typeLine !== (f.type ?? "").replace(/ - /g, " — ")) warnings.push(`${e.name}: type "${f.type}" corrected to "${type.typeLine}"`);

    const costs = faceSplit(f.cost ?? "").filter(Boolean);
    const siteCost = costs.map(costToSite).join(" // ");
    const isDfc = f.layout === "double-faced";
    const back = isDfc && f.back ? tokens.get(f.back) : undefined;
    if (isDfc && !f.back) warnings.push(`${e.name}: double-faced with no back face`);
    if (isDfc && f.back && !back) warnings.push(`${e.name}: back face "${f.back}" is not in the tokens file`);
    const pic = input.picture(pics(e.name));
    if (!pic) warnings.push(`${e.name}: no picture`);

    const base = {
      name: e.name,
      manaValue: 0,
      colors: colorsOf(f.color ?? ""),
      supertypes: type.supertypes,
      types: type.types,
      subtypes: type.subtypes,
      rarity,
      tags: (f.tags ?? "").split(/\s+/).filter(Boolean).map((t) => t.toLowerCase()),
      related: [...new Set([...(f.related ?? "").split("|").filter(Boolean), ...(tokenNames.get(e.name) ?? [])])],
      ...(tokenFaces.has(e.name) ? { tokens: [...tokenFaces.get(e.name)!.values()] } : {}),
      status: (input.status.get(e.name) ?? "placeholder") as OnlineStatus,
      picture: pic?.picture ?? null,
      pictureFile: pic?.pictureFile ?? null,
    };

    if (isDfc) {
      const types = faceSplit(f.type ?? "");
      const parts = (f.text ?? "").split(/\n---\n|\n---$/);
      const hasBack = parts.length > 1;
      const frontText = hasBack ? parts.slice(0, -1).join("\n---\n") : (f.text ?? "");
      const backText = hasBack ? parts[parts.length - 1]! : (back?.f.text ?? "");
      const ptHalves = (f.pt ?? "").split(/\s*\/\/\s*/);
      const backName = back?.name ?? f.back ?? `${e.name} (back)`;
      const frontType = parseType(types[0] ?? "");
      const frontCost = costs[0] ? costToSite(costs[0]) : "";
      const backType = types[1] ?? back?.f.type ?? "";
      const backFace = face(backName, costs[1] ? costToSite(costs[1]) : "", backType, ptHalves[1] ?? back?.f.pt ?? "", backText, input.picture(pics(backName)));
      if (!backFace.picture) warnings.push(`${e.name}: no picture for the back face ${backName}`);
      return {
        ...base,
        cost: frontCost,
        manaValue: manaValue(frontCost, ""),
        typeLine: frontType.typeLine,
        supertypes: frontType.supertypes,
        types: frontType.types,
        subtypes: frontType.subtypes,
        power: ptOf(ptHalves[0] ?? "")[0],
        toughness: ptOf(ptHalves[0] ?? "")[1],
        text: frontText,
        layout: "double-faced",
        backFace,
      };
    }

    const ptHalves = (f.pt ?? "").split(/\s*\/\/\s*/);
    return {
      ...base,
      cost: siteCost,
      manaValue: manaValue(siteCost, type.typeLine),
      typeLine: type.typeLine,
      power: ptOf(ptHalves[0] ?? "")[0],
      toughness: ptOf(ptHalves[0] ?? "")[1],
      text: f.text ?? "",
      layout: type.typeLine.includes(" // ") ? "split" : "normal",
      backFace: null,
    };
  }

  for (const [family, versions] of basics) {
    versions.sort((a, b) => a.version - b.version);
    const first = versions[0]!.entry;
    const type = parseType(first.f.type ?? "");
    const basicVersions = versions.flatMap((v) => {
      const p = input.picture(pics(v.entry.name));
      if (!p) warnings.push(`${v.entry.name}: no picture`);
      return p ? [p] : [];
    });
    out.push({
      name: family,
      cost: "",
      manaValue: 0,
      colors: colorsOf(first.f.color ?? ""),
      typeLine: type.typeLine,
      supertypes: type.supertypes,
      types: type.types,
      subtypes: type.subtypes,
      power: null,
      toughness: null,
      text: first.f.text ?? "",
      rarity: "basic",
      tags: [],
      layout: "normal",
      backFace: null,
      related: [],
      status: "implemented",
      picture: basicVersions[0]?.picture ?? null,
      pictureFile: basicVersions[0]?.pictureFile ?? null,
      basicVersions,
    });
  }

  out.sort((a, b) => a.name.localeCompare(b.name, "en"));
  return { file: cardsFileSchema.parse({ schemaVersion: 1, generatedAt: input.generatedAt, cards: out }), warnings };
}
