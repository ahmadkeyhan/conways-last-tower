import { describe, expect, it } from 'vitest';
import {
  countAlive, createGrid, editableRulesets, getCell, History, RULESETS, seedWithNoise, setCell, step,
} from '../src/engine';
import type { GridBuffer, RulesetName } from '../src/engine';
import { scoreSoup, selectOpeningSoup } from '../src/liveness';
import type { SoupDraw, SoupParams } from '../src/liveness';

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bytes(grid: { data: Uint8Array }): number[] {
  return [...grid.data];
}

describe('engine', () => {
  it.each<[RulesetName, RulesetName[]]>([
    ['classic', ['classic']],
    ['highlife', ['classic', 'highlife']],
    ['daynight', ['classic', 'highlife', 'daynight']],
    ['maze', ['classic', 'highlife', 'daynight', 'maze']],
    ['brain', ['brain']],
  ])('caps edit-mode rules at %s', (minted, allowed) => {
    expect(editableRulesets(minted)).toEqual(allowed);
  });

  it('blinker is period 2', () => {
    const g0 = createGrid(5, 5);
    setCell(g0, 2, 1, 1);
    setCell(g0, 2, 2, 1);
    setCell(g0, 2, 3, 1);
    const snap = g0.data.slice();
    const g1 = step(g0, RULESETS.classic);
    expect(getCell(g1, 1, 2)).toBe(1);
    expect(getCell(g1, 2, 2)).toBe(1);
    expect(getCell(g1, 3, 2)).toBe(1);
    expect(countAlive(g1)).toBe(3);
    const g2 = step(g1, RULESETS.classic);
    expect(bytes({ data: g2.data })).toEqual([...snap]);
  });

  it('block is a still life', () => {
    const block = createGrid(4, 4);
    setCell(block, 1, 1, 1);
    setCell(block, 1, 2, 1);
    setCell(block, 2, 1, 1);
    setCell(block, 2, 2, 1);
    const snap = block.data.slice();
    const next = step(block, RULESETS.classic);
    expect(bytes({ data: next.data })).toEqual([...snap]);
  });

  it('glider keeps 5 live cells for 8 steps', () => {
    let gl = createGrid(12, 12);
    setCell(gl, 1, 2, 1);
    setCell(gl, 2, 3, 1);
    setCell(gl, 3, 1, 1);
    setCell(gl, 3, 2, 1);
    setCell(gl, 3, 3, 1);
    for (let i = 0; i < 8; i++) {
      gl = step(gl, RULESETS.classic);
      expect(countAlive(gl)).toBe(5);
    }
  });

  it("Brian's Brain cycles 1 → 2 → 0", () => {
    const brain = createGrid(5, 5);
    setCell(brain, 2, 1, 1);
    setCell(brain, 2, 3, 1);
    const br1 = step(brain, RULESETS.brain);
    expect(getCell(br1, 2, 1)).toBe(2);
    expect(getCell(br1, 2, 3)).toBe(2);
    expect(getCell(br1, 2, 2)).toBe(1);
    const br2 = step(br1, RULESETS.brain);
    expect(getCell(br2, 2, 1)).toBe(0);
    expect(getCell(br2, 2, 3)).toBe(0);
  });

  it('history caps and trimTo rewinds the generation count', () => {
    const hist = new History(5);
    let cur = createGrid(3, 3);
    setCell(cur, 0, 0, 1);
    for (let i = 0; i < 8; i++) {
      hist.push(cur);
      cur = step(cur, RULESETS.classic);
    }
    expect(hist.length).toBe(5);
    expect(hist.totalGenerations).toBe(8);
    expect(hist.oldestGeneration).toBe(3);
    hist.trimTo(2);
    expect(hist.length).toBe(3);
    expect(hist.totalGenerations).toBe(6);
  });

  it('torus wrap connects the edges', () => {
    const gb = createGrid(8, 8);
    setCell(gb, 0, 0, 1);
    setCell(gb, 0, 7, 1);
    setCell(gb, 7, 0, 1);
    const gb1 = step(gb, RULESETS.classic);
    // Each corner has the other two as neighbors, so all three survive.
    // (7,7) sees all three through the wrap and is born.
    expect(getCell(gb1, 0, 0)).toBe(1);
    expect(getCell(gb1, 0, 7)).toBe(1);
    expect(getCell(gb1, 7, 0)).toBe(1);
    expect(getCell(gb1, 7, 7)).toBe(1);
    expect(countAlive(gb1)).toBe(4);

    let bl = createGrid(8, 8);
    setCell(bl, 0, 3, 1);
    setCell(bl, 0, 4, 1);
    setCell(bl, 0, 5, 1);
    bl = step(bl, RULESETS.classic);
    expect(getCell(bl, 0, 4)).toBe(1);
    expect(getCell(bl, 1, 4)).toBe(1);
    expect(getCell(bl, 7, 4)).toBe(1);
    bl = step(bl, RULESETS.classic);
    expect(countAlive(bl)).toBe(3);
  });

  it('seedWithNoise plus step is byte-identical for the same rng', () => {
    const run = (seed: number) => {
      const rng = mulberry32(seed);
      let grid = seedWithNoise(20, 20, 0.3, 0.12, 10, 20, 'classic', rng);
      for (let i = 0; i < 30; i++) grid = step(grid, RULESETS.classic);
      return bytes(grid);
    };
    expect(run(1)).toEqual(run(1));
    expect(run(1)).not.toEqual(run(2));
  });
});

function placeBlinker(grid: GridBuffer, row: number, col: number): void {
  setCell(grid, row, col, 1);
  setCell(grid, row, col + 1, 1);
  setCell(grid, row, col + 2, 1);
}

function blinkerField(): GridBuffer {
  const grid = createGrid(16, 16);
  for (const row of [2, 6, 10, 14]) {
    placeBlinker(grid, row, 2);
    placeBlinker(grid, row, 8);
  }
  return grid;
}

function glider(): GridBuffer {
  const grid = createGrid(16, 16);
  setCell(grid, 1, 2, 1);
  setCell(grid, 2, 3, 1);
  setCell(grid, 3, 1, 1);
  setCell(grid, 3, 2, 1);
  setCell(grid, 3, 3, 1);
  return grid;
}

function blockAt(row: number, col: number): GridBuffer {
  const grid = createGrid(16, 16);
  setCell(grid, row, col, 1);
  setCell(grid, row, col + 1, 1);
  setCell(grid, row + 1, col, 1);
  setCell(grid, row + 1, col + 1, 1);
  return grid;
}

function scripted(grids: GridBuffer[]): SoupDraw {
  let i = 0;
  return () => grids[i++];
}

const PARAMS: SoupParams = { density: 0.3, frequency: 0.1, offsetX: 0, offsetY: 0 };

describe('soup gate', () => {
  it('a still life and a blinker field fail Classic', () => {
    const still = scoreSoup(blockAt(1, 1), 'classic');
    expect(still.pass).toBe(false);
    expect(still.fails).toContain('change');
    expect(still.period).toBe(1);

    const blink = scoreSoup(blinkerField(), 'classic');
    expect(blink.pass).toBe(false);
    expect(blink.fails).toContain('period');
    expect(blink.period).toBe(2);
  });

  it('a maze that is already frozen fails the growth check', () => {
    const score = scoreSoup(createGrid(8, 8), 'maze');
    expect(score.pass).toBe(false);
    expect(score.fails).toContain('growth');
  });

  it('selectOpeningSoup is byte-identical for the same rng', () => {
    const run = (seed: number) => bytes(selectOpeningSoup(
      24, 'classic', PARAMS, mulberry32(seed),
    ));
    expect(run(42)).toEqual(run(42));
  });

  it('keeps the closer failure, not the last draw', () => {
    const ship = glider();
    const blink = blinkerField();
    const grids = [blink, ship, blink, blink, blink, blink, blink, blink];
    const kept = selectOpeningSoup(16, 'classic', PARAMS, mulberry32(7), scripted(grids));
    expect(bytes(kept)).toEqual(bytes(ship));
    expect(getCell(kept, 1, 2)).toBe(1);
    expect(countAlive(kept)).toBe(5);
  });

  it('an equal rank keeps the earlier attempt', () => {
    const first = blockAt(1, 1);
    const second = blockAt(8, 8);
    const empty = () => createGrid(16, 16);
    const grids = [first, second, empty(), empty(), empty(), empty(), empty(), empty()];
    const kept = selectOpeningSoup(16, 'classic', PARAMS, mulberry32(9), scripted(grids));
    expect(getCell(kept, 1, 1)).toBe(1);
    expect(getCell(kept, 8, 8)).toBe(0);
  });
});
