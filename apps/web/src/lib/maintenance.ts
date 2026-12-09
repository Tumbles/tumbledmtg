import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The card-update pause. While a card patch is being put live, the card update script writes `maintenance.json` next to
 * the card list ({ "message": "...", "until": <epoch ms> }) and removes it when the game server is back. `until` is a
 * safety stop: a pause that was never lifted ends on its own.
 */
export const MAINTENANCE_MESSAGE = "A card update is in progress. New games can't start until it finishes, in a few minutes. Games already in progress are not affected.";

const file = () => process.env.MAINTENANCE_FILE || (process.env.CARDS_JSON ? join(dirname(process.env.CARDS_JSON), "maintenance.json") : "");

const g = globalThis as unknown as { maintenanceCache?: { at: number; value: string | null } };

/** The message to show while new games are paused, or null. */
export function maintenance(now = Date.now()): string | null {
  if (g.maintenanceCache && now - g.maintenanceCache.at < 2000 && now >= g.maintenanceCache.at) return g.maintenanceCache.value;
  let value: string | null = null;
  const f = file();
  if (f) {
    try {
      const j = JSON.parse(readFileSync(f, "utf8")) as { message?: string; until?: number };
      if (!j.until || j.until > now) value = j.message || MAINTENANCE_MESSAGE;
    } catch { /* no file: not paused */ }
  }
  g.maintenanceCache = { at: now, value };
  return value;
}
