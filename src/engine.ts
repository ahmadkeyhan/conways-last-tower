import { createNoise2D } from 'simplex-noise';

// ── Types ─────────────────────────────────────────────────────────────────────

export type CellState = 0 | 1 | 2; // 0=dead  1=alive  2=dying (Brian's Brain)

// Read-only grid view — used by History snapshots and Renderer.
// Dense rows × cols layout: index = row * cols + col
export type Grid = {
  readonly rows: number;
  readonly cols: number;
  readonly data: Uint8Array;
};

// Live simulation buffer — owns both front (data) and back arrays.
// step() writes into back and returns the pair swapped; no Uint8Array is
// allocated per generation once a GridBuffer exists.
//
// TORUS TOPOLOGY: the world wraps at every edge — a cell leaving the right
// side reappears on the left, top wraps to bottom, and so on. data/back are
// plain rows × cols arrays (index = row * cols + col); there is no margin.
export type GridBuffer = {
  readonly rows: number;
  readonly cols: number;
  readonly data: Uint8Array; // current generation (front)
  readonly back: Uint8Array; // write scratch — do not read externally
};

function cellIndex(grid: Grid, row: number, col: number): number {
  return row * grid.cols + col;
}

// ── Rulesets ──────────────────────────────────────────────────────────────────

export type StandardRuleset = { kind: 'standard'; born: number[]; survive: number[] };
export type BrainRuleset    = { kind: 'brain' };
export type Ruleset         = StandardRuleset | BrainRuleset;

export const RULESETS = {
  classic:  { kind: 'standard' as const, born: [3],          survive: [2, 3] },
  highlife: { kind: 'standard' as const, born: [3, 6],       survive: [2, 3] },
  maze:     { kind: 'standard' as const, born: [3],          survive: [1, 2, 3, 4, 5] },
  daynight: { kind: 'standard' as const, born: [3, 6, 7, 8], survive: [3, 4, 6, 7, 8] },
  brain:    { kind: 'brain' as const },
} satisfies Record<string, Ruleset>;

export type RulesetName = keyof typeof RULESETS;

const EDITABLE_RULESETS: readonly RulesetName[] = ['classic', 'highlife', 'daynight', 'maze'];

export function editableRulesets(minted: RulesetName): readonly RulesetName[] {
  const ceiling = EDITABLE_RULESETS.indexOf(minted);
  return ceiling === -1 ? [minted] : EDITABLE_RULESETS.slice(0, ceiling + 1);
}

// ── Grid primitives ───────────────────────────────────────────────────────────

export function createGrid(rows: number, cols: number): GridBuffer {
  const size = rows * cols;
  return {
    rows, cols,
    data: new Uint8Array(size),
    back: new Uint8Array(size),
  };
}

// Produces a new GridBuffer from any Grid — copies the cell data, allocates a
// fresh back buffer.
export function cloneGrid(grid: Grid): GridBuffer {
  const buf = createGrid(grid.rows, grid.cols);
  buf.data.set(grid.data);
  return buf;
}

// Dense rows × cols copy — the layout History stores and the renderer
// consumes. Always returns a fresh copy.
export function innerSnapshot(grid: Grid): Grid {
  return { rows: grid.rows, cols: grid.cols, data: grid.data.slice() };
}

export function setCell(grid: Grid, row: number, col: number, state: CellState): void {
  grid.data[cellIndex(grid, row, col)] = state;
}

export function getCell(grid: Grid, row: number, col: number): CellState {
  return grid.data[cellIndex(grid, row, col)] as CellState;
}

// Returns a new GridBuffer with the cells randomized; does not mutate the source.
export function randomizeGrid(grid: Grid, density = 0.3, rng = Math.random): GridBuffer {
  const buf = createGrid(grid.rows, grid.cols);
  for (let i = 0; i < buf.data.length; i++) {
    buf.data[i] = rng() < density ? 1 : 0;
  }
  return buf;
}

// ── Simplex-noise seeding ──────────────────────────────────────────────────────
//
// Clustered openings sustain Life longer than uniform scatter: dense pockets feed
// each other while sparse gaps give patterns room to travel. After sampling the
// noise field we enforce ruleset-specific live-cell floors/ceilings so no token
// dies instantly or fossilizes — silent correction along the noise gradient.

// Min/max live-cell fraction per ruleset (of total cells).
export const DENSITY_MINIMUMS: Record<RulesetName, number> = {
  classic: 0.12, highlife: 0.12, daynight: 0.18, maze: 0.03, brain: 0.03,
};
export const DENSITY_MAXIMUMS: Record<RulesetName, number> = {
  classic: 0.65, highlife: 0.65, daynight: 0.70, maze: 0.10, brain: 0.10,
};

export function seedWithNoise(
  rows: number, cols: number, density: number,
  frequency: number, offsetX: number, offsetY: number,
  ruleset: RulesetName, rng: () => number = Math.random,
): GridBuffer {
  const noise2D = createNoise2D(rng); // permutation seeded from rng → deterministic
  const size = rows * cols;
  const data = new Uint8Array(size);
  const noiseVals = new Float32Array(size);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const n = (noise2D((c + offsetX) * frequency, (r + offsetY) * frequency) + 1) / 2; // 0–1
      // Small rng perturbation breaks the mechanical smoothness of pure noise.
      noiseVals[r * cols + c] = n + (rng() * 2 - 1) * 0.08;
    }
  }

  // Simplex output isn't uniform (it clusters near 0.5), so a fixed value
  // threshold wouldn't hit the target density. Instead keep the `target`
  // HIGHEST-noise cells — exactly `density` of the grid, biased to the noise
  // peaks so the live cells form organic clusters. Clamp the count into the
  // ruleset's [min, max] guard band (silent floor/ceiling — no instant death,
  // no instant fossilization).
  const minCells = Math.round(DENSITY_MINIMUMS[ruleset] * size);
  const maxCells = Math.round(DENSITY_MAXIMUMS[ruleset] * size);
  const target = Math.min(maxCells, Math.max(minCells, Math.round(density * size)));

  const idx = Array.from({ length: size }, (_, i) => i);
  idx.sort((a, b) => noiseVals[b] - noiseVals[a]); // highest noise first
  for (let k = 0; k < target; k++) data[idx[k]] = 1;

  return { rows, cols, data, back: new Uint8Array(size) };
}

// ── Neighbor counting (exported utility; NOT inlined inside step) ─────────────

export function countAliveNeighbors(grid: Grid, row: number, col: number): number {
  const { rows, cols, data } = grid;
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = (row + dr + rows) % rows; // torus wrap
      const nc = (col + dc + cols) % cols;
      if (data[nr * cols + nc] === 1) n++;
    }
  }
  return n;
}

export function countAlive(grid: Grid): number {
  let n = 0;
  const { data } = grid;
  for (let i = 0; i < data.length; i++) if (data[i] === 1) n++;
  return n;
}

// ── Step ──────────────────────────────────────────────────────────────────────
//
// Writes the next generation into buf.back, then returns the buffer pair
// with data/back swapped — zero Uint8Array allocations per call.
//
// TORUS TOPOLOGY: neighbor reads wrap at every edge. Row offsets are computed
// once per row (top/bottom wrap) and column wrap is handled per cell at the
// two horizontal extremes; interior cells use the fast contiguous offsets.
//
// Inner-loop optimisations:
//   • Uint8Array[9] born/survive lookup tables replace Array.includes (O(1)
//     typed-array load vs. O(k) linear scan on every cell).
//   • Standard-ruleset neighbor sum is a direct data[offset] addition —
//     valid because standard rulesets only produce states 0 and 1.
//   • Brian's Brain uses `& 1` to mask dying cells (state 2) from the count.

export function step(buf: GridBuffer, ruleset: Ruleset): GridBuffer {
  const { rows, cols } = buf;
  const read  = buf.data;
  const write = buf.back;

  const isBrain      = ruleset.kind === 'brain';
  const bornSet      = new Uint8Array(9);
  const surviveSet   = new Uint8Array(9);
  if (!isBrain) {
    for (const b of (ruleset as StandardRuleset).born)    bornSet[b]    = 1;
    for (const s of (ruleset as StandardRuleset).survive) surviveSet[s] = 1;
  }

  for (let r = 0; r < rows; r++) {
    const up   = (r === 0 ? rows - 1 : r - 1) * cols; // torus wrap rows
    const mid  = r * cols;
    const down = (r === rows - 1 ? 0 : r + 1) * cols;

    for (let c = 0; c < cols; c++) {
      const cl = c === 0        ? cols - 1 : c - 1; // torus wrap cols
      const cr = c === cols - 1 ? 0        : c + 1;
      const i  = mid + c;

      if (isBrain) {
        const state = read[i];
        if (state === 1) { write[i] = 2; continue; }
        if (state === 2) { write[i] = 0; continue; }
        const n = (read[up + cl] & 1) + (read[up + c] & 1) + (read[up + cr] & 1)
                + (read[mid + cl] & 1)                      + (read[mid + cr] & 1)
                + (read[down + cl] & 1) + (read[down + c] & 1) + (read[down + cr] & 1);
        write[i] = n === 2 ? 1 : 0;
      } else {
        const n = read[up + cl] + read[up + c] + read[up + cr]
                + read[mid + cl]               + read[mid + cr]
                + read[down + cl] + read[down + c] + read[down + cr];
        write[i] = read[i] === 1 ? surviveSet[n] : bornSet[n];
      }
    }
  }

  // Swap — one cheap object literal, no Uint8Array allocation
  return { rows, cols, data: write, back: read };
}

// ── History ───────────────────────────────────────────────────────────────────
//
// Stores lightweight Grid snapshots: data.slice() copies only, no back buffer.
// push() accepts any Grid (GridBuffer satisfies Grid structurally).

export class History {
  private stack: Grid[] = [];
  private _total = 0;
  readonly maxDepth: number;

  constructor(maxDepth: number) { this.maxDepth = maxDepth; }

  push(buf: Grid): void {
    // innerSnapshot copies the cell data — the stack always holds independent
    // dense rows × cols snapshots.
    this.stack.push(innerSnapshot(buf));
    this._total++;
    if (this.stack.length > this.maxDepth) this.stack.shift();
  }

  get(index: number): Grid | undefined { return this.stack[index]; }
  peek(): Grid | undefined              { return this.stack[this.stack.length - 1]; }

  trimTo(stackIndex: number): void {
    const removed = this.stack.length - stackIndex - 1;
    if (removed <= 0) return;
    this.stack = this.stack.slice(0, stackIndex + 1);
    this._total -= removed;
  }

  toArray(): Grid[] { return this.stack.slice(); }

  get length():           number { return this.stack.length; }
  get totalGenerations(): number { return this._total; }
  get oldestGeneration(): number { return this._total - this.stack.length; }
}

// ── Utilities ─────────────────────────────────────────────────────────────────

export function printGrid(grid: Grid): string {
  const { rows, cols, data } = grid;
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const s = data[cellIndex(grid, r, c)];
      line += s === 0 ? '.' : s === 1 ? '#' : 'o';
    }
    lines.push(line);
  }
  return lines.join('\n');
}
