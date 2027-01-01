import { createHmac, timingSafeEqual } from "node:crypto";
import type { GameFacts } from "./stats";

/**
 * The web app's side of the game server contract (docs/game-server-api.md): match creation,
 * seat tokens and the shared secret.
 */

export interface GameDeckCard {
  name: string;
  count: number;
  /** Basic lands: the art version number ("TBLD Mountain69.png" → 69). */
  art?: number;
}

export interface GameServerMatch {
  matchId: string;
  format: string;
  bestOf: number;
  /** Games each seat has before game 1 (a Grand Final's head start); absent for none. */
  wins?: number[];
  /** Each player's time for the whole match; null = no clock. */
  clock: { seconds: number } | null;
  /** Tournament matches: the ready countdown before game 1. */
  /** Ranked, league and tournament matches: the TumbleBot button works for one turn cycle per game. */
  competitive: boolean;
  /** The match can be watched with a watch token (tournament, custom and vs AI matches). */
  spectators: boolean;
  /** Both seats are AI and the games follow one another until the match is deleted (an admin's TumbleBot loop, lib/bot-loop.ts). */
  endless?: boolean;
  readySeconds: number | null;
  /** Time to sideboard before each game after the first; null for best of 1. */
  sideboardSeconds: number | null;
  disconnectSeconds: number;
  /** A seat with `ai: true` (Play vs AI) is played by Forge's AI and has no userId. */
  players: { seat: number; userId?: string; ai?: boolean; name: string; /** URL of the player's avatar picture; none shows initials. */ avatar?: string; deck: { main: GameDeckCard[]; sideboard: GameDeckCard[] } }[];
  eventsUrl: string;
  returnUrl: string;
  /** Tournament matches: the tournament's page, for the button back in the end-of-match popup. */
  tournamentUrl?: string;
  /** A visitor with no account, and the deck they chose: the game client gives that seat the visitors' end-of-game window. */
  guest?: { seat: number; deckId: string };
}

export interface GameServerClient {
  createMatch(m: GameServerMatch): Promise<void>;
  /** Ends the match, posting nothing. Returns the game that was being played, if one was. */
  deleteMatch(matchId: string): Promise<(GameFacts & { game: number }) | void>;
}

export const TOKEN_TTL_SECONDS = 6 * 3600;

const secret = () => process.env.GAME_SERVER_SECRET ?? "";
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** A JWT (HS256) that lets one user take one seat in one match. */
export function seatToken(p: { matchId: string; seat: number; userId: string; name: string }, now = Date.now(), key = secret()): string {
  if (!key) throw new Error("GAME_SERVER_SECRET is not set");
  const iat = Math.floor(now / 1000);
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: p.userId, match: p.matchId, seat: p.seat, name: p.name, iat, exp: iat + TOKEN_TTL_SECONDS }))}`;
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

/** A JWT (HS256) that lets one person watch one match: no seat, `watch: true`. The game server refuses it for a match sent without `spectators`. */
export function watchToken(p: { matchId: string; userId: string; name: string }, now = Date.now(), key = secret()): string {
  if (!key) throw new Error("GAME_SERVER_SECRET is not set");
  const iat = Math.floor(now / 1000);
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: p.userId, match: p.matchId, watch: true, name: p.name, iat, exp: iat + TOKEN_TTL_SECONDS }))}`;
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

/** The payload of a valid, unexpired seat token, or null. The game server does the same check. */
export function verifySeatToken(token: string, now = Date.now(), key = secret()) {
  const [h, p, sig] = token.split(".");
  if (!h || !p || !sig || !key) return null;
  const want = createHmac("sha256", key).update(`${h}.${p}`).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const payload = JSON.parse(Buffer.from(p, "base64url").toString()) as { sub: string; match: string; seat: number; name: string; exp: number };
    return payload.exp * 1000 > now ? payload : null;
  } catch {
    return null;
  }
}

/** True when a request carries the shared secret as `Authorization: Bearer …`. */
export function hasSecret(req: Request): boolean {
  const key = secret();
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${key}`);
  return Boolean(key) && got.length === want.length && timingSafeEqual(got, want);
}

/** The game client's origin, as a browser names it. */
export function gameOrigin(): string | null {
  const base = process.env.GAME_CLIENT_URL || process.env.GAME_SERVER_URL || "";
  return URL.canParse(base) ? new URL(base).origin : null;
}

/** Where players open a match: the game client, with the seat token in the fragment (never sent to a server). */
export function matchClientUrl(matchId: string, token: string): string {
  const base = (process.env.GAME_CLIENT_URL || process.env.GAME_SERVER_URL || "").replace(/\/$/, "");
  return `${base}/match/${encodeURIComponent(matchId)}#token=${token}`;
}

export const siteUrl = () => (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
/** The URL the game server posts events to (inside Docker: the web container's address). */
export const eventsUrl = () => `${(process.env.WEB_INTERNAL_URL || siteUrl()).replace(/\/$/, "")}/api/internal/game-server`;

class HttpGameServer implements GameServerClient {
  constructor(private readonly base: string) {}
  private async call(method: string, path: string, body?: unknown) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { authorization: `Bearer ${secret()}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok && !(method === "DELETE" && res.status === 404)) {
      throw new Error(`game server ${method} ${path}: ${res.status} ${await res.text().catch(() => "")}`.trim());
    }
    return res;
  }
  async createMatch(m: GameServerMatch) { await this.call("POST", "/internal/matches", m); }
  async deleteMatch(id: string) {
    const res = await this.call("DELETE", `/internal/matches/${encodeURIComponent(id)}`);
    if (res.status === 200) return (await res.json()) as GameFacts & { game: number };
  }
}

/** Matches in progress on the game server (its /internal/health), or null when it can't be reached. Tests replace it with `setGameServerCount`. */
export async function gameServerMatchCount(): Promise<number | null> {
  if (g.matchCount) return g.matchCount();
  const url = process.env.GAME_SERVER_URL?.replace(/\/$/, "");
  if (!url) return null;
  try {
    const res = await fetch(`${url}/internal/health`, { headers: { authorization: `Bearer ${secret()}` }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const n = ((await res.json()) as { matches?: unknown }).matches;
    return typeof n === "number" ? n : null;
  } catch {
    return null;
  }
}
export function setGameServerCount(f: (() => Promise<number | null>) | undefined) {
  g.matchCount = f;
}

const g = globalThis as unknown as { gameServer?: GameServerClient; matchCount?: () => Promise<number | null> };

/** The configured game server. Tests replace it with `setGameServer`. */
export function gameServer(): GameServerClient {
  if (g.gameServer) return g.gameServer;
  const url = process.env.GAME_SERVER_URL?.replace(/\/$/, "");
  return url ? new HttpGameServer(url) : { createMatch: async () => { throw new Error("GAME_SERVER_URL is not set"); }, deleteMatch: async () => {} };
}
export function setGameServer(client: GameServerClient | undefined) {
  g.gameServer = client;
}
