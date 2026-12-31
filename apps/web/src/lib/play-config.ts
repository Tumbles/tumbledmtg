/** Settings for online play. Safe to import in the browser. */

export interface ClockPreset {
  id: string;
  label: string;
  /** Each player's time for the whole match, shared by its games; null = no clock. */
  seconds: number | null;
}

/** Every clock a match can have. Old matches may have 25 or 40 (per game, before match clocks). */
export const CLOCKS: readonly ClockPreset[] = [
  { id: "5", label: "5 minutes", seconds: 5 * 60 },
  { id: "10", label: "10 minutes", seconds: 10 * 60 },
  { id: "15", label: "15 minutes", seconds: 15 * 60 },
  { id: "22", label: "22 minutes", seconds: 22 * 60 },
  { id: "30", label: "30 minutes", seconds: 30 * 60 },
  { id: "25", label: "25 minutes", seconds: 25 * 60 },
  { id: "40", label: "40 minutes", seconds: 40 * 60 },
  { id: "none", label: "No clock", seconds: null },
];
export const clockById = (id: string) => CLOCKS.find((c) => c.id === id);

/** The clocks custom games offer, by best of, and the default of each. */
export const CLOCK_CHOICES: Record<number, { ids: readonly string[]; default: string }> = {
  1: { ids: ["10", "15", "5", "none"], default: "10" },
  3: { ids: ["22", "30", "15", "none"], default: "22" },
};
export const DEFAULT_BEST_OF = 3;

/** Before each game after the first, each player has this long to sideboard (not counted on the clock). */
export const SIDEBOARD_SECONDS = 120;

/** A player who stays disconnected this long loses the match. */
export const DISCONNECT_SECONDS = 180;

/** Formats that can be played online. Duplex comes last (game server change 8). */
export const PLAY_FORMATS = ["standard"] as const;

export interface QueueDef {
  id: string;
  label: string;
  format: string;
  bestOf: number;
  clock: string;
  /** Matches count for ratings (lib/ratings.ts). */
  rated: boolean;
  source: "queue" | "league";
  /** False until it can be joined. */
  open: boolean;
}

/** The play menu's big buttons, equally prominent. There is no casual queue: custom games are the casual way to play. */
export const QUEUES: readonly QueueDef[] = [
  // Every game is best of 3 with a 22-minute match clock; only custom games may pick best of 1 (Brett, 2026-11-29)
  { id: "standard-ranked", label: "Ranked", format: "standard", bestOf: 3, clock: "22", rated: true, source: "queue", open: true },
  { id: "standard-league", label: "League", format: "standard", bestOf: 3, clock: "22", rated: false, source: "league", open: true },
];
export const queueById = (id: string) => QUEUES.find((q) => q.id === id);

/** Leagues (docs/spec-leagues.md): one per calendar month in this time zone. */
export const LEAGUE_TZ = "America/Los_Angeles";
/** A run ends after this many matches with a result. */
export const LEAGUE_RUN_MATCHES = 5;
/** Two runs that have met can meet again once both players have waited this long and neither has a new opponent waiting. */
export const LEAGUE_REPEAT_WAIT_MS = 5 * 60_000;
/** Each run can play at most this many repeat matches. */
export const LEAGUE_REPEATS_PER_RUN = 1;
/** Two players can play each other at most this many times in one league. */
export const LEAGUE_PAIR_CAP = 3;

/** A match that hasn't finished after this long no longer counts as the player's current match. */
export const MATCH_STALE_MS = 6 * 3600_000;

/** Queue entries and open games of a player who has had no site tab open for this long are removed. */
export const AWAY_MS = 60_000;

/** Matches anyone may watch: all but ranked (queue) and league matches (Brett, 2026-12-30). */
export const spectatable = (source: string) => source !== "queue" && source !== "league";

/** An admin's repeating TumbleBot against TumbleBot (lib/bot-loop.ts): one endless match, whose ID starts like this. */
export const BOT_LOOP_PREFIX = "obs-";
export const isBotLoop = (matchId: string) => matchId.startsWith(BOT_LOOP_PREFIX);

export const SOURCE_LABELS: Record<string, string> = { custom: "Custom game", queue: "Queue", league: "League", tournament: "Tournament", ai: "Vs AI" };
export const REASON_LABELS: Record<string, string> = {
  game_loss: "", concede: "concession", timeout: "time ran out", disconnect: "disconnection", draw: "draw",
  abandoned: "abandoned", cancelled: "cancelled", stopped: "stopped by an admin", update: "stopped for a game server update", server_error: "the game server couldn't start it",
};
