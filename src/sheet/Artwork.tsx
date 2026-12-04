import { useEffect, useRef } from 'react';
import { deriveToken } from '../bootloader';
import { innerSnapshot, RULESETS, step } from '../engine';
import { selectOpeningSoup } from '../liveness';
import { Renderer } from '../renderer';
import { createSeedRandom } from './seed';

const SIZE = 256;
const pending = new Map<HTMLCanvasElement, () => void>();
let frame: number | undefined;
let source: HTMLCanvasElement | undefined;

function renderNext() {
  frame = undefined;
  const job = pending.entries().next().value;
  if (!job) return;
  const [canvas, render] = job;
  pending.delete(canvas);
  render();
  if (pending.size) frame = requestAnimationFrame(renderNext);
}

function paint(canvas: HTMLCanvasElement, hash: string) {
  const rng = createSeedRandom(hash);
  const { traits, skin } = deriveToken(rng);
  const size = traits.gridSize;
  let grid = selectOpeningSoup(size, traits.ruleset, {
    density: traits.seedDensity,
    frequency: traits.noiseFrequency,
    offsetX: traits.noiseOffsetX,
    offsetY: traits.noiseOffsetY,
  }, rng);

  source ??= document.createElement('canvas');
  const renderer = new Renderer({
    canvas: source,
    skin,
    tileWidth: 4,
    rows: size,
    cols: size,
    historyDepth: traits.historyDepth,
    shape: traits.shape,
  });
  try {
    renderer.resize(SIZE, SIZE);
    renderer.commitLayer(innerSnapshot(grid));
    const ruleset = RULESETS[traits.ruleset];
    for (let generation = 1; generation <= size + 1; generation++) {
      grid = step(grid, ruleset);
      renderer.commitLayer(innerSnapshot(grid));
    }
    renderer.renderCapture();
    canvas.getContext('2d')!.drawImage(source, 0, 0, SIZE, SIZE);
  } finally {
    renderer.dispose();
  }
}

export default function Artwork({ hash, background }: { hash: string; background: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        pending.delete(canvas);
        return;
      }
      pending.set(canvas, () => {
        observer.disconnect();
        try {
          paint(canvas, hash);
        } catch (error) {
          console.error('Could not render tower thumbnail', error);
          canvas.dataset.failed = 'true';
        }
      });
      frame ??= requestAnimationFrame(renderNext);
    }, { rootMargin: '160px' });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      pending.delete(canvas);
    };
  }, [hash]);

  return (
    <div className="token-art" style={{ backgroundColor: background }}>
      <canvas ref={ref} width={SIZE} height={SIZE} role="img" aria-label={`Tower ${hash.slice(0, 8)}`} />
      <span>Artwork unavailable</span>
    </div>
  );
}
