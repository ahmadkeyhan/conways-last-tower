// bootloader.art integration.
// window.$bootloader comes from public/bootloader.js (boot:web@1.0.0), loaded
// before the app module. Keep that file standalone. Do not bundle it.
import type { RulesetName } from './engine';
import { deriveSkin, type Skin } from './skin';
import {
  weightedPick, sampleDensity, rarityTier,
  RULESET_WEIGHTS, RULESET_POINTS,
  GRID_TIER_WEIGHTS, GRID_TIER_POINTS, GRID_TIER_RANGE,
  ACCENT_WEIGHTS, ACCENT_POINTS,
  PALETTE_WEIGHTS, PALETTE_POINTS, PALETTE_LABEL,
  SHAPE_WEIGHTS, SHAPE_POINTS, SHAPE_LABEL,
  type AccentVariant, type PaletteMode, type ShapeKind, type RarityTier,
} from './rarity';

type BootloaderAPI = {
  hash: string;
  rnd: () => number;
  iteration: number;
  isCapture: boolean;
  setFeatures: (features: Record<string, string | number | boolean>) => void;
  capture: () => void;
};
declare global {
  interface Window { $bootloader: BootloaderAPI }
}

export type TokenTraits = {
  gridSize:     number;
  ruleset:      RulesetName;
  historyDepth: number;
  seedDensity:  number;
  noiseFrequency: number;
  noiseOffsetX:   number;
  noiseOffsetY:   number;
  skinId:       string;
  accent:       AccentVariant;
  palette:      PaletteMode;
  shape:        ShapeKind;
  rarity:       RarityTier;
};

export type BootContext = {
  rng:    () => number;
  traits: TokenTraits;
  skin:   Skin;
  // True while bootloader is rendering the thumbnail (?c=true, or the
  // platform capture). The app fast-forwards to a full cube and calls capture().
  isCapture: boolean;
  capture:   () => void;
};

export const RULESET_LABEL: Record<RulesetName, string> = {
  classic:  'Classic',
  highlife: 'HighLife',
  maze:     'Maze',
  daynight: 'Day & Night',
  brain:    "Brian's Brain",
};

const ACCENT_CAP: Record<AccentVariant, string> = {
  White:         'White Cap',
  Complementary: 'Complementary Cap',
  Prismatic:     'Prismatic Cap',
  Pulse:         'Pulse Cap',
  Dark:          'Dark Cap',
  Chrome:        'Chrome Cap',
};

export function deriveToken(rng: () => number) {
  const lerp = (min: number, max: number): number => Math.floor(rng() * (max - min + 1)) + min;

  // Fixed draw order, deterministic per seed:
  //   ruleset → palette → accent → skin → gridTier+value → density → shape
  const ruleset       = weightedPick(rng, RULESET_WEIGHTS);
  const paletteMode   = weightedPick(rng, PALETTE_WEIGHTS);
  const accentVariant = weightedPick(rng, ACCENT_WEIGHTS);

  const skin = deriveSkin(rng, {
    brainSwap: ruleset === 'brain',
    paletteMode,
    accentVariant,
  });

  const gridTier   = weightedPick(rng, GRID_TIER_WEIGHTS);
  const [gLo, gHi] = GRID_TIER_RANGE[gridTier];
  const gridSize   = lerp(gLo, gHi);

  const seedDensity = sampleDensity(rng, ruleset);

  // Attempt 1 of the soup gate uses these.
  const noiseFrequency = 0.08 + rng() * 0.12;
  const noiseOffsetX   = rng() * 1000;
  const noiseOffsetY   = rng() * 1000;

  const shape = weightedPick(rng, SHAPE_WEIGHTS);

  // Drawn last so it does not move the feature stream above.
  const historyDepth = lerp(100, 200);

  const points =
    RULESET_POINTS[ruleset] +
    GRID_TIER_POINTS[gridTier] +
    ACCENT_POINTS[accentVariant] +
    PALETTE_POINTS[paletteMode] +
    SHAPE_POINTS[shape];
  const rarity = rarityTier(points);

  const traits: TokenTraits = {
    gridSize, ruleset, historyDepth, seedDensity,
    noiseFrequency, noiseOffsetX, noiseOffsetY,
    skinId: skin.id, accent: accentVariant, palette: paletteMode, shape, rarity,
  };

  const skinFeature =
    paletteMode === 'bnw'       ? 'Greyscale'
    : paletteMode === 'prismatic' ? 'Spectrum'
    : skin.name;

  const visual = `${PALETTE_LABEL[paletteMode]} / ${ACCENT_CAP[accentVariant]}`;

  const features = {
    'Ruleset':   RULESET_LABEL[ruleset],
    'Shape':     SHAPE_LABEL[shape],
    'Grid Size': gridTier,
    'Skin':      skinFeature,
    'Visual':    visual,
    'Rarity':    rarity,
  };

  return { traits, skin, features };
}

export function initBoot(): BootContext {
  const api = window.$bootloader;
  const rng = () => api.rnd();
  const { traits, skin, features } = deriveToken(rng);
  api.setFeatures(features);

  return {
    rng, traits, skin,
    isCapture: api.isCapture,
    capture: () => api.capture(),
  };
}
