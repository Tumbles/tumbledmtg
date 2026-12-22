/**
 * Usage: pnpm cards:export --forge <TBLD_forge dir> --out <cards.json> [--verify-output <file>] [--java <java>] [--pool <dir>]
 * --pool: read cards.txt and tokens.txt from this folder instead of the forge's pool (the card patch's dry run).
 * Writes `cards.json` from the pool that TBLD_forge keeps (forge-gui/res/tbld/pool and /pics). Read-only on TBLD_forge.
 * Each card's status comes from `java tbld-pool/TbldPool.java verify --list ""` (run here unless --verify-output
 * names a saved copy of its output). Then: pnpm cards:import --cards <cards.json> --pictures <forge>/forge-gui/res/tbld/pics
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { backCostOf, buildCards, parsePool, parseVerify } from "@tbld/cards/pool";

const { values } = parseArgs({
  options: {
    forge: { type: "string" },
    out: { type: "string" },
    "verify-output": { type: "string" },
    java: { type: "string", default: process.env.JAVA ?? "java" },
    pool: { type: "string" },
  },
});
if (!values.forge || !values.out) throw new Error("--forge and --out are required");
const forge = resolve(values.forge);
const poolDir = values.pool ? resolve(values.pool) : join(forge, "forge-gui/res/tbld/pool");
const picsDir = join(forge, "forge-gui/res/tbld/pics");

const verifyText = values["verify-output"]
  ? readFileSync(values["verify-output"], "utf8")
  : execFileSync(values.java!, ["tbld-pool/TbldPool.java", "verify", "--list", ""], { cwd: forge, encoding: "utf8", maxBuffer: 64 << 20 });

const hashes = new Map<string, string>();
const { file, warnings } = buildCards({
  cards: parsePool(readFileSync(join(poolDir, "cards.txt"), "utf8")),
  tokens: parsePool(readFileSync(join(poolDir, "tokens.txt"), "utf8")),
  status: parseVerify(verifyText),
  generatedAt: new Date().toISOString(),
  picture: (name) => {
    const path = join(picsDir, name);
    if (!existsSync(path)) return null;
    if (!hashes.has(name)) hashes.set(name, createHash("sha256").update(readFileSync(path)).digest("hex"));
    return { picture: hashes.get(name)!, pictureFile: name };
  },
});

// Costs of castable back sides come from the game's card files. A failure here must not stop a card launch.
try {
  const dir = join(forge, "forge-gui/res/cardsfolder/tbld");
  const names = new Set(file.cards.map((c) => c.name));
  file.backCosts = Object.fromEntries(
    readdirSync(dir).filter((f) => f.endsWith(".txt")).sort()
      .flatMap((f) => { const b = backCostOf(readFileSync(join(dir, f), "utf8")); return b && names.has(b[0]) ? [b] : []; }),
  );
} catch (e) {
  warnings.push(`back side costs were not read: ${(e as Error).message}`);
}

mkdirSync(dirname(resolve(values.out)), { recursive: true });
writeFileSync(values.out, JSON.stringify(file) + "\n");
const byStatus = new Map<string, number>();
for (const c of file.cards) byStatus.set(c.status, (byStatus.get(c.status) ?? 0) + 1);
console.log(`${file.cards.length} cards and ${Object.keys(file.backCosts ?? {}).length} back side costs written to ${values.out}:`, Object.fromEntries(byStatus));
for (const w of warnings) console.log("warning:", w);
