import { chooseQuestion, questionKey, type Question } from "@/lib/traits/chooser";
import { TRAITS } from "@/lib/traits/list";
import { scoringCard, type Model } from "@/lib/traits/model";
import { solve, solvePressed, type Solution } from "@/lib/traits/solver";

type Work = { run: number; model: Model; skip: string[]; want: number; only: number | null; locked: number[] | null; thorough?: boolean };
/** `adopt`: a solution the other worker found from scratch for that run, to go on from. */
export type ToWorker = Work | { adopt: Solution; run: number };
export type FromWorker = { run: number; solution: Solution; thorough: boolean } | { run: number; question: Question | null };

const cross = TRAITS.flatMap((t, i) => (t.color ? [i] : []));
let latest = 0;
let last: { run: number; picks: string[]; solution: Solution; model: Model } | null = null;

/** The card costs of an earlier solution, for a model whose versions may be grouped into cards differently since. */
function carried(costs: Float64Array | undefined, was: Model, now: Model) {
  if (!costs) return undefined;
  const out = new Float64Array((now.cardCount + 1) * TRAITS.length);
  TRAITS.forEach((_, t) => {
    for (const version of now.groups.keys()) for (const side of [false, true]) out[t * now.cardCount + scoringCard(now, version, side)] = costs[t * was.cardCount + scoringCard(was, version, side)]!;
    out[now.cardCount * TRAITS.length + t] = costs[was.cardCount * TRAITS.length + t]!;
  });
  return out;
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  if ("adopt" in e.data) {
    if (last?.run === e.data.run) last.solution = e.data.adopt;
    return;
  }
  const { run, model, skip, want, only, locked, thorough = false } = e.data;
  latest = run;
  // A newer message waiting in line replaces this one.
  const stale = async (ms = 0) => {
    await new Promise((r) => setTimeout(r, ms));
    return latest !== run;
  };
  if (await stale(thorough ? 1000 : 0)) return;
  // Going on from the answers before (one more, or one undone) is quick and very close; from scratch, the result doesn't depend on what came before.
  const picks = model.picks.map((p) => JSON.stringify(p));
  const from = !thorough && last && String(last.model.floor.decks) === String(model.floor.decks) && picks.slice(0, last.picks.length).every((p, i) => p === last!.picks[i]) ? last : null;
  const solution = from
    ? solve(model.decks, model.cardCount, TRAITS.length, model.picks, { start: from.solution.y, top: from.solution.top, base: from.solution.base, conflict: from.solution.conflict, costs: carried(from.solution.costs, from.model, model), floor: model.floor })
    : solvePressed(model.decks, model.cardCount, TRAITS.length, model.picks, cross, model.scale, undefined, model.floor);
  last = { run, picks, solution, model };
  self.postMessage({ run, solution, thorough } satisfies FromWorker);
  const done = new Set(skip);
  for (let i = 0; i < want; i++) {
    if (await stale()) return;
    const question = await chooseQuestion({ ...model, traitCount: TRAITS.length, crossTraits: cross, solution, skip: done, only, locked, stop: stale });
    if (latest !== run) return;
    if (question) done.add(questionKey(question));
    self.postMessage({ run, question } satisfies FromWorker);
  }
};
