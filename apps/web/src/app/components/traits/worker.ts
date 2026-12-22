import { chooseQuestion, questionKey, type Question } from "@/lib/traits/chooser";
import { TRAITS } from "@/lib/traits/list";
import type { Model } from "@/lib/traits/model";
import { solve, type Solution } from "@/lib/traits/solver";

export type ToWorker = { run: number; model: Omit<Model, "groups">; skip: string[]; want: number; only: number | null };
export type FromWorker = { run: number; solution: Solution } | { run: number; question: Question | null };

const cross = TRAITS.flatMap((t, i) => (t.color ? [i] : []));
/** How long after the last answer the scores are worked out from scratch. That takes seconds, and an answer given meanwhile has to wait. */
const PAUSE = 8000;
let latest = 0;
let last: { picks: string[]; solution: Solution } | null = null;

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const { run, model, skip, want, only } = e.data;
  latest = run;
  // A newer message waiting in line replaces this one.
  const stale = async (ms = 0) => {
    await new Promise((r) => setTimeout(r, ms));
    return latest !== run;
  };
  if (await stale()) return;
  const picks = model.picks.map((p) => JSON.stringify(p));
  const work = (from?: Solution) => {
    const solution = solve(model.decks, model.cardCount, TRAITS.length, model.picks, from && { start: from.y, top: from.top, base: from.base, conflict: from.conflict });
    last = { picks, solution };
    self.postMessage({ run, solution } satisfies FromWorker);
    return solution;
  };
  // Going on from the answers before is quick and within a few points; from scratch, the result doesn't depend on what came before.
  const quick = last && last.picks.length <= picks.length && last.picks.every((p, i) => p === picks[i]);
  const solution = work(quick ? last!.solution : undefined);
  const done = new Set(skip);
  for (let i = 0; i < want; i++) {
    if (await stale()) return;
    const question = await chooseQuestion({ ...model, traitCount: TRAITS.length, crossTraits: cross, solution, skip: done, only, stop: stale });
    if (latest !== run) return;
    if (question) done.add(questionKey(question));
    self.postMessage({ run, question } satisfies FromWorker);
  }
  if (quick && !(await stale(PAUSE))) work();
};
