/**
 * A stand-in for the TBLD_forge game server, implementing the contract in docs/game-server-api.md
 * without playing any Magic: each player's page has buttons that end the current game.
 * For developing and testing the site's online play. Usage:
 *
 *   GAME_SERVER_SECRET=… pnpm game:mock          # listens on PORT (default 8091)
 *
 * and set GAME_SERVER_URL=http://localhost:8091 and the same GAME_SERVER_SECRET for the web app.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { verifySeatToken, type GameServerMatch } from "../src/lib/game-server";

const port = Number(process.env.PORT ?? 8091);
const secret = process.env.GAME_SERVER_SECRET ?? "";
if (!secret) throw new Error("GAME_SERVER_SECRET is not set");

interface Live {
  spec: GameServerMatch;
  connected: Set<number>;
  wins: Map<number, number>;
  game: number;
  over: boolean;
  log: string[];
}
const matches = new Map<string, Live>();

async function post(m: Live, event: Record<string, unknown>) {
  const res = await fetch(m.spec.eventsUrl, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ matchId: m.spec.matchId, ...event }),
  }).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }));
  if (!res.ok) console.error("event not accepted", event.type, res.status, await res.text());
}

const readBody = (req: IncomingMessage) =>
  new Promise<unknown>((resolve) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => { try { resolve(JSON.parse(s || "{}")); } catch { resolve(null); } });
  });

function send(res: ServerResponse, status: number, body?: unknown, type = "application/json") {
  res.writeHead(status, { "content-type": type });
  res.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
}

function seatFromToken(id: string, token: string) {
  const t = verifySeatToken(token, Date.now(), secret);
  const m = matches.get(id);
  if (!t || !m || t.match !== id || !m.spec.players.some((p) => p.seat === t.seat && p.userId === t.sub)) return null;
  return { m, seat: t.seat };
}

/** Ends the current game (`winnerSeat` null: drawn). A match has no draws: it ends when a player has won more than half of its
 * games, or when "best of" games have been played and one player leads; otherwise another game is played. */
async function endGame(m: Live, winnerSeat: number | null, reason: string) {
  if (winnerSeat !== null) m.wins.set(winnerSeat, (m.wins.get(winnerSeat) ?? 0) + 1);
  const winner = winnerSeat === null ? null : m.spec.players.find((p) => p.seat === winnerSeat)!.name;
  const log = [...m.log, winner ? `Game ${m.game}: ${winner} wins (${reason}).` : `Game ${m.game}: drawn.`];
  await post(m, { type: "game_ended", game: m.game, winnerSeat, reason: winnerSeat === null ? "draw" : reason, log });
  m.log = [];
  const [a, b] = m.spec.players.map((p) => m.wins.get(p.seat) ?? 0) as [number, number];
  const lead = a === b ? null : a > b ? m.spec.players[0]!.seat : m.spec.players[1]!.seat;
  if (Math.max(a, b) > m.spec.bestOf / 2 || (m.game >= m.spec.bestOf && lead !== null)) {
    m.over = true;
    await post(m, { type: "match_ended", winnerSeat: lead, reason: winnerSeat === null ? "draw" : reason });
  } else {
    m.game++;
  }
}

const PAGE = `<!doctype html><meta charset="utf-8"><title>Mock match</title>
<style>body{font:16px system-ui;background:#14151a;color:#e6e7ec;padding:24px}button{font:inherit;margin-right:8px}</style>
<h1>Mock match</h1><p id="who"></p><p id="state"></p>
<p><button id="win">Win this game</button><button id="concede">Concede this game</button><button id="draw">Draw this game</button></p>
<p><a id="back">Back to the match page</a></p>
<script>
const id = location.pathname.split("/").pop();
const token = new URLSearchParams(location.hash.slice(1)).get("token") || sessionStorage.getItem("token:" + id);
sessionStorage.setItem("token:" + id, token); history.replaceState(null, "", location.pathname);
const api = (path, body) => fetch("/mock/" + id + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, ...body }) }).then(r => r.json());
async function refresh() {
  const s = await api("/state");
  if (s.error) { document.getElementById("state").textContent = s.error; return; }
  document.getElementById("who").textContent = "You are seat " + s.seat + " (" + s.name + ")";
  document.getElementById("state").textContent = s.over ? "Match over." : (s.connected < s.seats ? "Waiting for your opponent to connect." : "Game " + s.game + " · wins " + s.wins);
  document.getElementById("back").href = s.returnUrl;
  for (const b of ["win", "concede", "draw"]) document.getElementById(b).disabled = s.over || s.connected < s.seats;
}
for (const b of ["win", "concede", "draw"]) document.getElementById(b).onclick = () => api("/action", { action: b }).then(refresh);
api("/connect").then(refresh); setInterval(refresh, 1000);
</script>`;

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const parts = url.pathname.split("/").filter(Boolean);
  const authed = req.headers.authorization === `Bearer ${secret}`;

  if (parts[0] === "internal") {
    if (!authed) return send(res, 401, { error: "Bad secret." });
    if (req.method === "POST" && parts[1] === "matches") {
      const spec = (await readBody(req)) as GameServerMatch | null;
      if (!spec?.matchId || !spec.players?.length) return send(res, 400, { error: "Bad match." });
      if (matches.has(spec.matchId)) return send(res, 200, {});
      matches.set(spec.matchId, { spec, connected: new Set(), wins: new Map(), game: 1, over: false, log: [] });
      console.log("match", spec.matchId, spec.players.map((p) => `${p.name} (${p.deck.main.reduce((n, c) => n + c.count, 0)} cards)`).join(" vs "));
      return send(res, 201, {});
    }
    if (req.method === "DELETE" && parts[1] === "matches" && parts[2]) return send(res, matches.delete(parts[2]) ? 204 : 404);
    if (req.method === "GET" && parts[1] === "health") return send(res, 200, { matches: matches.size });
    return send(res, 404, { error: "Not found." });
  }

  if (req.method === "GET" && parts[0] === "match" && parts[1]) return send(res, 200, PAGE, "text/html");

  if (req.method === "POST" && parts[0] === "mock" && parts[1]) {
    const b = (await readBody(req)) as { token?: string; action?: string } | null;
    const found = seatFromToken(parts[1], b?.token ?? "");
    if (!found) return send(res, 403, { error: "This seat token isn't valid for this match." });
    const { m, seat } = found;
    if (parts[2] === "connect" && !m.connected.has(seat)) {
      m.connected.add(seat);
      m.log.push(`${m.spec.players.find((p) => p.seat === seat)!.name} connected.`);
      if (m.connected.size === m.spec.players.length) await post(m, { type: "match_started" });
    }
    if (parts[2] === "action" && !m.over && m.connected.size === m.spec.players.length) {
      const other = m.spec.players.find((p) => p.seat !== seat)!.seat;
      if (b?.action === "win") await endGame(m, seat, "game_loss");
      if (b?.action === "concede") await endGame(m, other, "concede");
      if (b?.action === "draw") await endGame(m, null, "draw");
    }
    const me = m.spec.players.find((p) => p.seat === seat)!;
    return send(res, 200, {
      seat, name: me.name, seats: m.spec.players.length, connected: m.connected.size, game: m.game, over: m.over,
      wins: m.spec.players.map((p) => m.wins.get(p.seat) ?? 0).join("–"), returnUrl: m.spec.returnUrl,
    });
  }
  send(res, 404, { error: "Not found." });
}).listen(port, () => console.log(`mock game server on http://localhost:${port}`));
