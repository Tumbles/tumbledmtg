/**
 * Glicko-2 (docs/spec-leagues.md, "Glicko-2"). Ratings and uncertainties (RD) are on the usual 1500-based scale;
 * the maths runs on the Glicko-2 scale.
 */

const Q = 173.7178;

export interface GlickoSettings {
  rating: number;
  rd: number;
  volatility: number;
  /** The system constant tau. */
  tau: number;
  maxRd: number;
  /** One growth period. */
  periodMs: number;
}

export const GLICKO: GlickoSettings = { rating: 1500, rd: 350, volatility: 0.06, tau: 0.5, maxRd: 350, periodMs: 86_400_000 };

export interface Glicko {
  rating: number;
  rd: number;
  volatility: number;
}

export const newPlayer = (s: GlickoSettings = GLICKO): Glicko => ({ rating: s.rating, rd: s.rd, volatility: s.volatility });

/** The uncertainty after `ms` without a rated match: phi² grows by sigma² per period, up to the maximum. */
export function growRd(p: Glicko, ms: number, s: GlickoSettings = GLICKO): number {
  const phi = p.rd / Q;
  const t = Math.max(0, ms) / s.periodMs;
  return Math.min(Math.sqrt(phi * phi + p.volatility * p.volatility * t), s.maxRd / Q) * Q;
}

export const grow = (p: Glicko, ms: number, s: GlickoSettings = GLICKO): Glicko => ({ ...p, rd: growRd(p, ms, s) });

/** What the site shows: the rating less twice its uncertainty (800 for a new player). */
export const shown = (p: Glicko): number => Math.round(p.rating - 2 * p.rd);

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

export interface Result {
  opponent: Glicko;
  /** 1 win, 0.5 draw, 0 loss. */
  score: number;
}

/**
 * One rating period with `results`, Glicko-2 steps 3 to 8. The player's uncertainty is already grown, so step 6
 * uses it as it is; `step6Growth` restores the original step 6 (growing by the new volatility), which the
 * published worked example needs.
 */
export function update(p: Glicko, results: readonly Result[], s: GlickoSettings = GLICKO, step6Growth = false): Glicko {
  if (!results.length) return p;
  const mu = (p.rating - 1500) / Q;
  const phi = p.rd / Q;
  const sigma = p.volatility;
  let vInv = 0;
  let sum = 0;
  for (const r of results) {
    const muJ = (r.opponent.rating - 1500) / Q;
    const gj = g(r.opponent.rd / Q);
    const e = E(mu, muJ, r.opponent.rd / Q);
    vInv += gj * gj * e * (1 - e);
    sum += gj * (r.score - e);
  }
  const v = 1 / vInv;
  const delta = v * sum;

  // Step 5: the new volatility (Illinois algorithm)
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (s.tau * s.tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * s.tau) < 0) k++;
    B = a - k * s.tau;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > 1e-6) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C;
    fB = fC;
  }
  const sigmaNew = Math.exp(A / 2);

  const phiStar = step6Growth ? Math.sqrt(phi * phi + sigmaNew * sigmaNew) : phi;
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * sum;
  return { rating: Q * muNew + 1500, rd: Math.min(Q * phiNew, s.maxRd), volatility: sigmaNew };
}

/** A two-player match as one rating period for each player; both are updated from their states before the match. */
export function playMatch(a: Glicko, b: Glicko, scoreA: number, s: GlickoSettings = GLICKO): [Glicko, Glicko] {
  return [update(a, [{ opponent: b, score: scoreA }], s), update(b, [{ opponent: a, score: 1 - scoreA }], s)];
}
