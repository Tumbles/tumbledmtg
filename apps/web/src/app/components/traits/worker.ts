import { chooseQuestion, questionKey, type Question } from "@/lib/traits/chooser";
import { TRAITS } from "@/lib/traits/list";
import type { Model } from "@/lib/traits/model";
import { solve, type Solution } from "@/lib/traits/solver";

type Work = { run: number; model: Omit<Model, "groups">; skip: string[]; want: number; only: number | null; thorough?: boolean };
/** `adopt`: a solution the other worker found from scratch for that run, to go on from. */
export type ToWorker = Work | { adopt: Solution; run: number };
export type FromWorker = { run: number; solution: Solution; thorough: boolean } | { run: number; question: Question | null };

const cross = TRAITS.flatMap((t, i) => (t.color ? [i] : []));
let latest = 0;
let last: { run: number; picks: string[]; solution: Solution } | null = null;

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  if ("adopt" in e.data) {
    if (last?.run === e.data.run) last.solution = e.data.adopt;
    return;
  }
  const { run, model, skip, want, only, thorough = false } = e.data;
  latest = run;
  // A newer message waiting in line replaces this one.
  const stale = async (ms = 0) => {
    await new Promise((r) => setTimeout(r, ms));
    return latest !== run;
  };
  if (await stale(thorough ? 1000 : 0)) return;
  // Going on from the answers before (one more, or one undone) is quick and very close; from scratch, the result doesn't depend on what came before.
  const picks = model.picks.map((p) => JSON.stringify(p));
  const from = !thorough && last && picks.slice(0, last.picks.length).every((p, i) => p === last!.picks[i]) ? last.solution : null;
  const solution = solve(model.decks, model.cardCount, TRAITS.length, model.picks, from ? { start: from.y, top: from.top, base: from.base, conflict: from.conflict } : {});
  last = { run, picks, solution };
  self.postMessage({ run, solution, thorough } satisfies FromWorker);
  const done = new Set(skip);
  for (let i = 0; i < want; i++) {
    if (await stale()) return;
    const question = await chooseQuestion({ ...model, traitCount: TRAITS.length, crossTraits: cross, solution, skip: done, only, stop: stale });
    if (latest !== run) return;
    if (question) done.add(questionKey(question));
    self.postMessage({ run, question } satisfies FromWorker);
  }
};
