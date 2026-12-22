// Writes src/lib/back-costs.json: mana costs of castable back sides, which cards.json leaves out, from the game's card files.
// Usage: node scripts/back-costs.mjs <folder with the tbld_*.txt card files>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("Give the folder with the card files");
const out = {};
for (const f of readdirSync(dir).filter((f) => f.endsWith(".txt")).sort()) {
  const text = readFileSync(join(dir, f), "utf8");
  if (!/^AlternateMode:Modal\s*$/m.test(text)) continue;
  const [front, back] = text.split(/^ALTERNATE\s*$/m);
  const name = front.match(/^Name:(.+)$/m)?.[1].trim();
  const cost = back?.match(/^ManaCost:(.+)$/m)?.[1].trim();
  if (name && cost && cost !== "no cost") out[name] = cost.split(/\s+/).map((s) => `{${s}}`).join("");
}
writeFileSync(new URL("../src/lib/back-costs.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`${Object.keys(out).length} back sides`);
