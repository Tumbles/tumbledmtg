/** Tournament settings (docs/spec-tournaments.md). Safe to import in the browser. */

/** Weekly templates' day and time are in this time zone. Pages show times in the viewer's own. */
export const TOURNAMENT_TZ = "America/Vancouver";
/** A weekly tournament is created (and opens registration) this long before its start. */
export const WEEKLY_LEAD_MS = 7 * 24 * 3600_000;
export const CHECK_IN_MS = 30 * 60_000;
/** Missing players are removed this long after the scheduled start… */
export const REMOVE_MISSING_MS = 15 * 60_000;
/** …or, once this long has passed, when two thirds of checked-in players have voted to start. */
export const VOTE_AFTER_MS = 2 * 60_000;
/** Each round after the first is paired this long after the last match of the previous round ends. */
export const NEXT_ROUND_MS = 2 * 60_000;
export const MIN_PLAYERS = 3;

/** Every tournament match: best of 3, 22 minutes per player for the match, a 5-minute ready countdown. */
export const TOURNAMENT_BEST_OF = 3;
export const TOURNAMENT_CLOCK = "22";
/** Double elimination's Grand Final: one best of 5 (no bracket reset), the winners-bracket player starting a game up (Brett, 2026-12-21). */
export const GRAND_FINAL_BEST_OF = 5;
export const GRAND_FINAL_CLOCK = String(Math.ceil(Number(TOURNAMENT_CLOCK) * 1.33));
export const READY_SECONDS = 300;

/** Stars: S = round(STARS_PER_HALVING · log2(N / (STARS_ZERO_AT · p))), 0 to 5. */
export const STARS_PER_HALVING = 1.5;
export const STARS_ZERO_AT = 2;

export const STRUCTURE_LABELS: Record<string, string> = { single_elim: "Single elimination", double_elim: "Double elimination", swiss: "Swiss", round_robin: "Round robin", legacy: "Challonge" };
export const STATUS_LABELS: Record<string, string> = { upcoming: "Upcoming", waiting: "Waiting for players", running: "In progress", finished: "Finished", cancelled: "Cancelled" };
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Swiss rounds for a field of n players, unless the organiser sets them. */
export function swissRoundsFor(n: number): number {
  return n <= 8 ? 3 : n <= 16 ? 4 : n <= 32 ? 5 : n <= 64 ? 6 : 7;
}

/** "1st", "2nd", "5th–8th". */
export function placeLabel(low: number | null, high: number | null): string {
  if (!low) return "";
  const ord = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
  return high && high !== low ? `${ord(low)}–${ord(high)}` : ord(low);
}

/** TumbleBot settings: "Add TumbleBots so that the number of players is…" */
export const BOT_FILLS = ["none", "even", "mult4", "pow2"] as const;
export const BOT_FILL_LABELS: Record<string, string> = { none: "N/A", even: "Even", mult4: "A multiple of four", pow2: "A power of 2" };
/** The most TumbleBots an organiser can ask for. */
export const BOT_MAX = 64;

/** How many TumbleBots join `humans` players: at least `min`, and the fewest more that make the field fit `fill`. */
export function botsNeeded(humans: number, min: number, fill: string): number {
  const ok = (n: number) => fill === "even" ? n % 2 === 0 : fill === "mult4" ? n % 4 === 0 : fill === "pow2" ? n >= 1 && (n & (n - 1)) === 0 : true;
  let bots = Math.max(0, min);
  while (!ok(humans + bots)) bots++;
  return bots;
}
