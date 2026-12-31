/**
 * The matches inside an admin's repeating TumbleBot match (lib/bot-loop.ts) when it is run as best-of-three: one endless match on
 * the game server, whose games the site groups into matches as the game server groups a match's games. A match is decided once
 * a seat has won more than half of `bestOf` games, or `bestOf` games are played and one seat leads; drawn games go on.
 */
export interface Series {
  /** Per game: its number in its match, from 1. */
  position: number[];
  /** Per game: the seat that won the match if this game decided it, else null. */
  decided: (1 | 2 | null)[];
  /** The games of the match in progress: how many, and each seat's wins; zero when a match has just been decided. */
  open: { games: number; wins: [number, number] };
  /** Matches decided so far. */
  done: number;
}

/** `winners`: the winning seat of each game in order, null for a draw. */
export function seriesOf(winners: readonly (number | null)[], bestOf: number): Series {
  const position: number[] = [];
  const decided: (1 | 2 | null)[] = [];
  let w: [number, number] = [0, 0];
  let games = 0;
  let done = 0;
  for (const winner of winners) {
    games++;
    position.push(games);
    if (winner === 1) w[0]++;
    else if (winner === 2) w[1]++;
    const over = w[0] * 2 > bestOf || w[1] * 2 > bestOf || (games >= bestOf && w[0] !== w[1]);
    if (over) {
      decided.push(w[0] > w[1] ? 1 : 2);
      done++;
      games = 0;
      w = [0, 0];
    } else {
      decided.push(null);
    }
  }
  return { position, decided, open: { games, wins: w }, done };
}
