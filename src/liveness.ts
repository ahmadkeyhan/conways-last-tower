// Opening-soup gate. Density only fixes the live-cell count at generation 0.
// This runs the candidate forward on the CPU and keeps the first soup that
// stays alive without a short loop. Nothing here calls rng except the retry
// draws, and nothing here touches the renderer.
//
// Thresholds are hand-edited. Dev mode prints one line per attempt so a
// reload of the same hash can be compared after a change.

import {
  cloneGrid, countAlive, seedWithNoise, step, RULESETS,
} from './engine';
import type { Grid, GridBuffer, RulesetName } from './engine';
import { sampleDensity } from './rarity';

export const MAX_SOUP_ATTEMPTS = 8;

const PERIOD_CAP = 12;

export type SoupParams = {
  density: number;
  frequency: number;
  offsetX: number;
  offsetY: number;
};

export type FailCheck = 'pop' | 'change' | 'period' | 'growth' | 'settle';

export type SoupScore = {
  pass: boolean;
  fails: FailCheck[];
  /** Mean live fraction over the late window (maze: the final generation). */
  pop: number;
  /** Mean Hamming fraction over the late window. */
  change: number;
  /** Mean Hamming fraction over the maze growth window. 0 for other rules. */
  earlyChange: number;
  /** Shortest repeated-state period within the cap, or null. */
  period: number | null;
  /** First generation the pattern stays quiet, or null if it never settles. */
  settle: number | null;
};

type Gate = {
  kind: 'evolving' | 'maze';
  horizon: number;
  windowStart: number;
  windowEnd: number;
  earlyStart: number;
  earlyEnd: number;
  minPop: number;
  maxPop: number;
  minChange: number;
  minEarlyChange: number;
  /** Maze: reject a fossil that locks before this generation. 0 = unused. */
  minSettle: number;
};

// Floors sit inside the sampled distribution, not under it. A 2% change floor
// passed almost every Classic and HighLife soup, because the ash still twitches
// at about 5%. These numbers are hand-edited. The dev log is the way to move them.
// Evolving rules are judged on the last 24 generations, so an early burst cannot
// carry a run that has already gone quiet.
const GATES: Record<RulesetName, Gate> = {
  classic: {
    kind: 'evolving', horizon: 120,
    windowStart: 97, windowEnd: 120,
    earlyStart: 0, earlyEnd: 0,
    minPop: 0.07, maxPop: 0.55, minChange: 0.062, minEarlyChange: 0, minSettle: 0,
  },
  highlife: {
    kind: 'evolving', horizon: 120,
    windowStart: 97, windowEnd: 120,
    earlyStart: 0, earlyEnd: 0,
    minPop: 0.08, maxPop: 0.55, minChange: 0.07, minEarlyChange: 0, minSettle: 0,
  },
  daynight: {
    kind: 'evolving', horizon: 120,
    windowStart: 97, windowEnd: 120,
    earlyStart: 0, earlyEnd: 0,
    minPop: 0.18, maxPop: 0.70, minChange: 0.035, minEarlyChange: 0, minSettle: 0,
  },
  maze: {
    kind: 'maze', horizon: 100,
    windowStart: 100, windowEnd: 100,
    earlyStart: 10, earlyEnd: 30,
    minPop: 0.15, maxPop: 0.55, minChange: 0, minEarlyChange: 0.005, minSettle: 56,
  },
  // Dormant ruleset. Same band as Classic so a forced token still has a gate.
  brain: {
    kind: 'evolving', horizon: 120,
    windowStart: 97, windowEnd: 120,
    earlyStart: 0, earlyEnd: 0,
    minPop: 0.07, maxPop: 0.55, minChange: 0.062, minEarlyChange: 0, minSettle: 0,
  },
};

// A run has settled once this many generations in a row change less than QUIET_HAM.
const QUIET_HAM = 0.003;
const QUIET_RUN = 8;

export type SoupDraw = (params: SoupParams, rng: () => number) => GridBuffer;

function popMiss(pop: number, gate: Gate): number {
  if (pop < gate.minPop) return gate.minPop - pop;
  if (pop > gate.maxPop) return pop - gate.maxPop;
  return 0;
}

// Dual FNV-1a. One 32-bit hash collides too easily on a 128² grid.
function hashGrid(data: Uint8Array): readonly [number, number] {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x01000193);
  }
  return [h1 >>> 0, h2 >>> 0];
}

function sameHash(a: readonly [number, number], b: readonly [number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function hammingFrac(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n / a.length;
}

export function scoreSoup(soup: Grid, ruleset: RulesetName): SoupScore {
  const gate = GATES[ruleset];
  const rule = RULESETS[ruleset];
  const size = soup.rows * soup.cols;
  let grid = cloneGrid(soup);
  const hashes: Array<readonly [number, number] | undefined> = new Array(gate.horizon + 1);

  let popSum = 0;
  let changeSum = 0;
  let samples = 0;
  let earlySum = 0;
  let earlySamples = 0;
  let period: number | null = null;
  let settle: number | null = null;
  let quiet = 0;

  for (let gen = 1; gen <= gate.horizon; gen++) {
    const prev = grid.data;
    grid = step(grid, rule);
    const ham = hammingFrac(grid.data, prev);
    const hash = hashGrid(grid.data);
    hashes[gen] = hash;

    if (ham < QUIET_HAM) quiet++;
    else quiet = 0;
    if (settle === null && quiet >= QUIET_RUN) settle = gen - QUIET_RUN + 1;

    if (gen >= gate.earlyStart && gen <= gate.earlyEnd) {
      earlySum += ham;
      earlySamples++;
    }

    if (gen >= gate.windowStart && gen <= gate.windowEnd) {
      popSum += countAlive(grid) / size;
      changeSum += ham;
      samples++;
      if (period !== 1) {
        const look = Math.min(PERIOD_CAP, gen - 1);
        for (let p = 1; p <= look; p++) {
          const older = hashes[gen - p];
          if (older && sameHash(older, hash)) {
            period = p;
            break;
          }
        }
      }
    }
  }

  const pop = samples === 0 ? 0 : popSum / samples;
  const change = samples === 0 ? 0 : changeSum / samples;
  const earlyChange = earlySamples === 0 ? 0 : earlySum / earlySamples;
  const fails: FailCheck[] = [];

  if (gate.kind === 'maze') {
    if (earlyChange < gate.minEarlyChange) fails.push('growth');
    if (settle !== null && settle < gate.minSettle) fails.push('settle');
    if (pop < gate.minPop || pop > gate.maxPop) fails.push('pop');
  } else {
    if (period !== null) fails.push('period');
    if (pop < gate.minPop || pop > gate.maxPop) fails.push('pop');
    if (change < gate.minChange) fails.push('change');
  }

  return { pass: fails.length === 0, fails, pop, change, earlyChange, period, settle };
}

/** True when `challenger` is a closer failure than `incumbent`. A tie is false. */
export function isCloserFailure(ruleset: RulesetName, challenger: SoupScore, incumbent: SoupScore): boolean {
  const gate = GATES[ruleset];
  if (gate.kind === 'maze') {
    const challengerSettle = challenger.settle ?? gate.horizon + 1;
    const incumbentSettle = incumbent.settle ?? gate.horizon + 1;
    if (challengerSettle !== incumbentSettle) return challengerSettle > incumbentSettle;
    if (challenger.earlyChange !== incumbent.earlyChange) {
      return challenger.earlyChange > incumbent.earlyChange;
    }
    return popMiss(challenger.pop, gate) < popMiss(incumbent.pop, gate);
  }
  const challengerLoops = challenger.period !== null;
  const incumbentLoops = incumbent.period !== null;
  if (challengerLoops !== incumbentLoops) return !challengerLoops;
  const challengerMiss = popMiss(challenger.pop, gate);
  const incumbentMiss = popMiss(incumbent.pop, gate);
  if (challengerMiss !== incumbentMiss) return challengerMiss < incumbentMiss;
  return challenger.change > incumbent.change;
}

function rankReason(ruleset: RulesetName, score: SoupScore): string {
  const gate = GATES[ruleset];
  const miss = popMiss(score.pop, gate).toFixed(3);
  if (gate.kind === 'maze') {
    const settle = score.settle === null ? 'still growing' : `settled gen ${score.settle}`;
    return `${settle}, early growth ${score.earlyChange.toFixed(3)}, pop miss ${miss}`;
  }
  const period = score.period === null ? 'no short period' : `period ${score.period}`;
  return `${period}, pop miss ${miss}, change ${score.change.toFixed(3)}`;
}

// Same ranges as the opening draw in initBoot. Only called after a candidate fails,
// which is after features() has already run.
function resample(rng: () => number, ruleset: RulesetName): SoupParams {
  return {
    density: sampleDensity(rng, ruleset),
    frequency: 0.08 + rng() * 0.12,
    offsetX: rng() * 1000,
    offsetY: rng() * 1000,
  };
}

function defaultDraw(n: number, ruleset: RulesetName): SoupDraw {
  return (params, rng) => seedWithNoise(
    n, n, params.density,
    params.frequency, params.offsetX, params.offsetY,
    ruleset, rng,
  );
}

function devLog(line: string): void {
  if (import.meta.env.DEV) console.info(line);
}

function formatAttempt(
  attempt: number,
  ruleset: RulesetName,
  n: number,
  params: SoupParams,
  score: SoupScore,
): string {
  const verdict = score.pass ? 'PASS' : `FAIL ${score.fails.join('+')}`;
  const period = score.period === null ? 'none' : String(score.period);
  const early = ruleset === 'maze'
    ? ` early=${score.earlyChange.toFixed(3)} settle=${score.settle === null ? 'none' : score.settle}`
    : '';
  return `[soup] ${attempt}/${MAX_SOUP_ATTEMPTS} ${ruleset} ${n}×${n} density ${params.density.toFixed(3)} ${verdict} pop=${score.pop.toFixed(3)} change=${score.change.toFixed(3)} period=${period}${early}`;
}

/**
 * First soup that passes the gate. After 8 failures, the closest failure.
 * `draw` exists so tests can feed fixed grids. The app uses the noise seeder.
 */
export function selectOpeningSoup(
  n: number,
  ruleset: RulesetName,
  initial: SoupParams,
  rng: () => number,
  draw: SoupDraw = defaultDraw(n, ruleset),
): GridBuffer {
  const failures: { grid: GridBuffer; score: SoupScore; attempt: number }[] = [];
  let params = initial;

  for (let attempt = 1; attempt <= MAX_SOUP_ATTEMPTS; attempt++) {
    const grid = draw(params, rng);
    const score = scoreSoup(grid, ruleset);
    devLog(formatAttempt(attempt, ruleset, n, params, score));
    if (score.pass) return grid;
    failures.push({ grid, score, attempt });
    if (attempt < MAX_SOUP_ATTEMPTS) params = resample(rng, ruleset);
  }

  let best = failures[0];
  for (let i = 1; i < failures.length; i++) {
    if (isCloserFailure(ruleset, failures[i].score, best.score)) best = failures[i];
  }
  devLog(`[soup] kept ${best.attempt}/${MAX_SOUP_ATTEMPTS} — ${rankReason(ruleset, best.score)}`);
  return best.grid;
}
