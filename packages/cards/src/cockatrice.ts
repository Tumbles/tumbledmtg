import type { PoolEntry } from "./pool";

/**
 * Reads Brett's Cockatrice card files (`tumbled-mtg-cards.xml`, `tokens.xml`) into the same entries as
 * `parsePool`. A port of `TbldPool.parseXml` in TBLD_forge, so a snapshot from the old Cockatrice repository
 * and the current pool go through the same steps. Without the corrections file: those apply to today's data only.
 */

const EMBLEM_PIC = /^!Player (\w+) Emblem$/;

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, g: string) => {
    switch (g) {
      case "amp": return "&";
      case "lt": return "<";
      case "gt": return ">";
      case "quot": return '"';
      case "apos": return "'";
      default: return String.fromCodePoint(g.startsWith("#x") ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
    }
  });
}

function field(body: string, tag: string): string {
  const m = body.match(new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return m ? decode(m[2]!) : "";
}

const normType = (t: string) => t.replace(/\t/g, " ").replace(/\s+[-—–]\s+/g, " - ").replace(/\s+/g, " ").trim();

function normText(t: string): string {
  return t.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();
}

const stripTbld = (n: string) => (n.startsWith("TBLD ") ? n.slice(5) : n);

/** Letters and digits only, lower case, accents removed: "TBLD Séance.png" and "Seance" meet. */
export function pictureKey(name: string): string {
  return name.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseCockatriceXml(xmlText: string, opts: { tokens: boolean }): PoolEntry[] {
  const xml = xmlText.replace(/<!--[\s\S]*?-->/g, "");
  const out = new Map<string, PoolEntry>();
  for (const m of xml.matchAll(/<card>([\s\S]*?)<\/card>/g)) {
    const body = m[1]!;
    let name = field(body, "name").trim();
    const em = name.match(EMBLEM_PIC);
    if (em) name = `Player ${em[1]}`;
    else if (name.startsWith("TBLD ")) name = name.slice(5).trim();
    else continue;
    const f: Record<string, string> = {
      cost: field(body, "manacost").trim(),
      type: normType(field(body, "type")),
      pt: field(body, "pt").trim(),
      text: normText(field(body, "text")),
      rarity: field(body, "rarity").trim(),
      color: field(body, "color").trim(),
      tags: field(body, "tags").trim().replace(/\s+/g, " "),
      layout: field(body, "layout").trim(),
    };
    const related: string[] = [];
    for (const r of body.matchAll(/<(reverse-related|related)(\s[^>]*)?>([\s\S]*?)<\/\1>/g)) {
      const n = stripTbld(decode(r[3]!).trim());
      if (r[1] === "related" && r[2]?.includes("attach") && f.layout) f.back = n;
      else if (!related.includes(n)) related.push(n);
    }
    f.related = related.join("|");
    if (opts.tokens && body.includes("<dfc")) f.backface = "1";
    const key = name.toLowerCase();
    if (out.has(key)) continue; // a name that is in the file twice keeps its first entry
    // Empty fields are left out, as in cards.txt
    out.set(key, { name, f: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== "")) });
  }
  return [...out.values()];
}
