import { chooseQuestion, questionKey, type Question } from "@/lib/traits/chooser";
import { TRAITS } from "@/lib/traits/list";
import type { Model } from "@/lib/traits/model";
import { solve, type Solution } from "@/lib/traits/solver";

export type ToWorker = { run: number; model: Omit<Model, "groups">; skip: string[]; want: number; only: number | null };
/** `final`: worked out from scratch, so the same answers give the same scores in any order. Before it comes a quick one, close enough to go on with. */
export type FromWorker = { run: number; solution: Solution; final: boolean } | { run: number; question: Question | null };

const cross = TRAITS.flatMap((t, i) => (t.color ? [i] : []));
let latest = 0;
let last: { picks: string[]; solution: Solution } | null = null;

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const { run, model, skip, want, only } = e.data;
  latest = run;
  // A newer message waiting in line replaces this one.
  const stale = async () => {
    await new Promise((r) => setTimeout(r, 0));
    return latest !== run;
  };
  if (await stale()) return;
  const picks = model.picks.map((p) => JSON.stringify(p));
  if (last && last.picks.length <= picks.length && last.picks.every((p, i) => p === picks[i])) {
    const { y: start, top, lead, conflict } = last.solution;
    const solution = solve(model.decks, model.cardCount, TRAITS.length, model.picks, { start, top, lead, conflict });
    last = { picks, solution };
    self.postMessage({ run, solution, final: false } satisfies FromWorker);
    if (await stale()) return;
  }
  const solution = solve(model.decks, model.cardCount, TRAITS.length, model.picks);
  last = { picks, solution };
  self.postMessage({ run, solution, final: true } satisfies FromWorker);
  const done = new Set(skip);
  for (let i = 0; i < want; i++) {
    if (await stale()) return;
    const question = await chooseQuestion({ ...model, traitCount: TRAITS.length, crossTraits: cross, solution, skip: done, only, stop: stale });
    if (latest !== run) return;
    if (question) done.add(questionKey(question));
    self.postMessage({ run, question } satisfies FromWorker);
  }
};
