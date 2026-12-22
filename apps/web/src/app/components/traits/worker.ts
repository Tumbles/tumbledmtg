import { chooseQuestion, questionKey, type Question } from "@/lib/traits/chooser";
import { TRAITS } from "@/lib/traits/list";
import type { Model } from "@/lib/traits/model";
import { solve, type Solution } from "@/lib/traits/solver";

export type ToWorker = { run: number; model: Omit<Model, "groups">; skip: string[]; want: number; only: number | null };
export type FromWorker = { run: number; solution: Solution } | { run: number; question: Question | null };

const cross = TRAITS.flatMap((t, i) => (t.color ? [i] : []));
let latest = 0;

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const { run, model, skip, want, only } = e.data;
  latest = run;
  // A newer message waiting in line replaces this one.
  const stale = async () => {
    await new Promise((r) => setTimeout(r, 0));
    return latest !== run;
  };
  if (await stale()) return;
  // Always from scratch, so the same answers give the same scores in any order.
  const solution = solve(model.decks, model.cardCount, TRAITS.length, model.picks);
  self.postMessage({ run, solution } satisfies FromWorker);
  const done = new Set(skip);
  for (let i = 0; i < want; i++) {
    if (await stale()) return;
    const question = chooseQuestion({ ...model, traitCount: TRAITS.length, crossTraits: cross, solution, skip: done, only });
    if (question) done.add(questionKey(question));
    self.postMessage({ run, question } satisfies FromWorker);
  }
};
