import { PlayerLink } from "../avatar";
import Link from "next/link";
import type { PairingView, TournamentView } from "@/lib/tournaments";
import { bracketSize, dropTable, LOSERS, losersTables } from "@/lib/pairing";

type Round = TournamentView["rounds"][number];

const title = (i: number, total: number) => (total - i === 0 ? "Final" : total - i === 1 ? "Semifinals" : total - i === 2 ? "Quarterfinals" : `Round ${i}`);

/** A single-elimination bracket drawn as one column per round, with empty columns for rounds not paired yet. */
export function Bracket({ v }: { v: TournamentView }) {
  const rounds = v.rounds.filter((r) => r.stage === "bracket" || r.stage === "cut");
  const total = v.bracketRounds;
  if (!rounds.length || !total) return null;
  const first = rounds[0]!.roundNo;
  const by = (id: string | null) => v.players.find((x) => x.userId === id);
  const slot = (id: string | null, p: PairingView, games: number) => {
    const x = by(id);
    return (
      <div className={`bracket-slot${p.winner && p.winner === id ? " win" : ""}`}>
        <span>{x ? (<PlayerLink username={x.username} name={x.name} plain />) : "Bye"}</span>
        {p.status === "finished" && <b>{games}</b>}
      </div>
    );
  };
  const cols = Array.from({ length: total }, (_, k) => {
    const i = k + 1;
    const r: Round | undefined = rounds.find((x) => x.roundNo - first + 1 === i);
    return { i, r };
  });
  const tables0 = Math.max(1, rounds[0]!.pairings.filter((p) => p.table !== 2 || total > 1).length);
  return (
    <div className={`bracket${rounds.some((r) => r.pairings.some((p) => p.table === 2 && p.b)) && total > 1 ? " has-third" : ""}`}>
      {cols.map(({ i, r }) => {
        const pairings = r ? r.pairings.filter((p) => !(i === total && p.table === 2)) : [];
        const third = r && i === total ? r.pairings.find((p) => p.table === 2) : undefined;
        const count = r ? pairings.length : Math.max(1, Math.round(tables0 / 2 ** (i - 1)));
        return (
          <div className={`bracket-col${i < total ? " has-next" : ""}${i > 1 ? " has-prev" : ""}`} key={i}>
            <h3>{title(i, total)}</h3>
            <div className="bracket-matches">
              {Array.from({ length: count }, (_, n) => {
                const p = pairings[n];
                return (
                  <div className={`bracket-cell${n % 2 === 0 ? (n + 1 < count ? " pair-top" : "") : " pair-bottom"}`} key={n}>
                  <div className="bracket-match">
                    {i === total && third && third.b && (
                      <div className="bracket-match third">
                        <div className="muted small">3rd place</div>
                        {slot(third.a, third, third.gamesA)}{slot(third.b, third, third.gamesB)}
                        {third.matchId && <Link className="small" href={`/matches/${third.matchId}`}>{third.status === "finished" ? "Match" : "In progress"}</Link>}
                      </div>
                    )}
                    {p ? (
                      <>
                        {slot(p.a, p, p.gamesA)}
                        {p.b ? slot(p.b, p, p.gamesB) : <div className="bracket-slot muted">Bye</div>}
                        {p.matchId && <Link className="small" href={`/matches/${p.matchId}`}>{p.status === "finished" ? "Match" : p.status === "playing" ? "In progress" : "Waiting"}</Link>}
                      </>
                    ) : (
                      <>{[2 * n + 1, 2 * n + 2].map((t) => {
                        // Not paired yet: show the winner of the match feeding this slot as soon as that match is over
                        const feeder = i > 1 ? cols[i - 2]!.r?.pairings.find((x) => x.table === t) : undefined;
                        const w = feeder?.winner ? by(feeder.winner) : undefined;
                        return w
                          ? <div className="bracket-slot" key={t}><span><PlayerLink username={w.username} name={w.name} plain /></span></div>
                          : <div className="bracket-slot muted" key={t}>To be decided</div>;
                      })}</>
                    )}
                  </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface Column {
  title: string;
  /** The tournament round its matches are played in. */
  roundNo: number;
  tables: number[];
  /** For a match not paired yet: the earlier match (round, table) whose winner fills each side; null when unknown. */
  feeds: (table: number) => ([number, number] | null)[];
  /** How this column's matches join the next one. */
  next: "pairs" | "straight" | "none";
}

/** Double elimination: the winners bracket with the Grand Final after it, and the losers bracket under it. */
export function DoubleBracket({ v }: { v: TournamentView }) {
  const total = v.bracketRounds;
  if (!v.rounds.length || total < 4) return null;
  const k = total / 2;
  const size = bracketSize(v.players.filter((p) => p.seed !== null).length);
  const by = (id: string | null) => v.players.find((x) => x.userId === id);
  const seq = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i + 1);
  const winners: Column[] = seq(k).map((r) => ({
    title: r === k ? "Winners final" : `Winners round ${r}`, roundNo: r, tables: seq(size / 2 ** r),
    feeds: (t) => (r === 1 ? [null, null] : [[r - 1, 2 * t - 1], [r - 1, 2 * t]]), next: r === k ? "straight" : "pairs",
  }));
  winners.push({ title: "Grand Final", roundNo: total, tables: [1], feeds: () => [[k, 1], [total - 1, LOSERS + 1]], next: "none" });
  const losers: Column[] = seq(total - 2).map((j) => ({
    title: j === total - 2 ? "Losers final" : `Losers round ${j}`, roundNo: j + 1, tables: seq(losersTables(size, j), LOSERS),
    feeds: (t) => {
      const i = t - LOSERS;
      if (j === 1) return [null, null];
      // The second side of an even round is a loser dropping from the winners bracket
      if (j % 2 === 0) return [[j, t], [-(j / 2 + 1), dropTable(size, j / 2, i)]];
      return [[j, LOSERS + 2 * i - 1], [j, LOSERS + 2 * i]];
    },
    next: j === total - 2 ? "none" : j % 2 ? "straight" : "pairs",
  }));
  const match = (table: number) => (p: PairingView | undefined, col: Column) => {
    const slot = (id: string | null, games: number) => {
      const x = by(id);
      return (
        <div className={`bracket-slot${p?.winner && p.winner === id ? " win" : ""}`}>
          <span>{x ? <PlayerLink username={x.username} name={x.name} plain /> : "Bye"}</span>
          {p?.status === "finished" && <b>{games}</b>}
        </div>
      );
    };
    if (p) {
      return (
        <>
          {slot(p.a, p.gamesA)}
          {p.b ? slot(p.b, p.gamesB) : <div className="bracket-slot muted">Bye</div>}
          {p.matchId && <Link className="small" href={`/matches/${p.matchId}`}>{p.status === "finished" ? "Match" : p.status === "playing" ? "In progress" : "Waiting"}</Link>}
        </>
      );
    }
    const paired = v.rounds.some((r) => r.roundNo === col.roundNo);
    return col.feeds(table).map((f, side) => {
      const [round, t] = f ?? [0, 0];
      const source = v.rounds.find((r) => r.roundNo === Math.abs(round))?.pairings.find((x) => x.table === t);
      // A negative round means the loser of that match
      const id = !source?.winner ? null : round > 0 ? source.winner : source.winner === source.a ? source.b : source.a;
      const x = id ? by(id) : undefined;
      return x && !paired
        ? <div className="bracket-slot" key={side}><span><PlayerLink username={x.username} name={x.name} plain /></span></div>
        : <div className="bracket-slot muted" key={side}>{paired ? "—" : "To be decided"}</div>;
    });
  };
  const draw = (cols: Column[]) => (
    <div className="bracket">
      {cols.map((col, c) => (
        <div className={`bracket-col${col.next !== "none" ? " has-next" : ""}${c > 0 ? " has-prev" : ""}`} key={col.title}>
          <h3>{col.title}</h3>
          <div className="bracket-matches">
            {col.tables.map((table, n) => {
              const p = v.rounds.find((r) => r.roundNo === col.roundNo)?.pairings.find((x) => x.table === table);
              const pair = col.next !== "pairs" ? "" : n % 2 ? " pair-bottom" : n + 1 < col.tables.length ? " pair-top" : "";
              return (
                <div className={`bracket-cell${pair}`} key={table}>
                  <div className="bracket-match">
                    {col.title === "Grand Final" && <div className="muted small">Best of 5 · winners side starts 1–0</div>}
                    {match(table)(p, col)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <h2>Winners bracket</h2>
      {draw(winners)}
      <h2>Losers bracket</h2>
      {draw(losers)}
    </>
  );
}
