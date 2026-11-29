/** Settings for online play. Safe to import in the browser. */

export interface ClockPreset {
  id: string;
  label: string;
  /** Per player per game; null = no clock. */
  seconds: number | null;
}

export const CLOCKS: readonly ClockPreset[] = [
  { id: "25", label: "25 minutes", seconds: 25 * 60 },
  { id: "15", label: "15 minutes", seconds: 15 * 60 },
  { id: "40", label: "40 minutes", seconds: 40 * 60 },
  { id: "none", label: "No clock", seconds: null },
];
export const DEFAULT_CLOCK = "25";
export const clockById = (id: string) => CLOCKS.find((c) => c.id === id);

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
  /** Matches count for ratings (computed from all rated matches once ratings exist). */
  rated: boolean;
  source: "queue" | "league";
  /** False until it can be joined (the league comes with step 5). */
  open: boolean;
}

/** The play menu's big buttons, equally prominent. There is no casual queue: custom games are the casual way to play. */
export const QUEUES: readonly QueueDef[] = [
  { id: "standard-ranked", label: "Ranked", format: "standard", bestOf: 1, clock: "25", rated: true, source: "queue", open: true },
  { id: "standard-league", label: "League", format: "standard", bestOf: 3, clock: "25", rated: true, source: "league", open: false },
];
export const queueById = (id: string) => QUEUES.find((q) => q.id === id);

/** A match that hasn't finished after this long no longer counts as the player's current match. */
export const MATCH_STALE_MS = 6 * 3600_000;

/** Queue entries and open games of a player who has had no site tab open for this long are removed. */
export const AWAY_MS = 60_000;

export const SOURCE_LABELS: Record<string, string> = { custom: "Custom game", queue: "Queue", league: "League", tournament: "Tournament" };
export const REASON_LABELS: Record<string, string> = {
  game_loss: "", concede: "concession", timeout: "time ran out", disconnect: "disconnection", draw: "draw",
  abandoned: "abandoned", cancelled: "cancelled", server_error: "the game server couldn't start it",
};
