import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { expect, test, vi } from 'vitest';
import { initBoot } from '../src/bootloader';

const runtime = new Script(readFileSync(new URL('../public/bootloader.js', import.meta.url), 'utf8'));
// Captured from the v1 release commit (1af027e).
const v1Digest = '519687e4cc90191f918fbf546568b5100b46f054523935b1ef60d381d267faa1';

test.each(['query', 'preview'])('preserves v1 token output through %s seed input', (mode) => {
  const results = Array.from({ length: 128 }, (_, index) => {
    const seed = index === 0
      ? '0'.repeat(64)
      : createHash('sha256').update(`v1-token-${index}`).digest('hex');
    const iteration = index + 1;
    const postMessage = vi.fn();
    const browser = {
      parent: { postMessage },
      __BOOTLOADER_PREVIEW__: mode === 'preview' ? { seed, iteration, isCapture: true } : undefined,
    };
    runtime.runInNewContext({
      window: browser,
      URLSearchParams,
      URL,
      document: { referrer: 'https://bootloader.art/' },
      location: { search: mode === 'preview' ? '?s=deadbeef' : `?s=${seed}&i=${iteration}` },
    });

    vi.stubGlobal('window', browser);
    try {
      const { traits, skin, rng, isCapture } = initBoot();
      const { hash, iteration } = window.$bootloader;
      const features = postMessage.mock.calls.find(([message]) => message.id === 'bootloader:features')?.[0].data;
      expect(isCapture).toBe(mode === 'preview');
      return { hash, iteration, features, traits, skin, next: rng() };
    } finally {
      vi.unstubAllGlobals();
    }
  });

  expect(createHash('sha256').update(JSON.stringify(results)).digest('hex')).toBe(v1Digest);
});
