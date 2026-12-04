// The contact sheet generates 64-digit hex seeds. Match the standalone
// bootloader's seed folding and sfc32 stream without modifying its runtime.
export function createSeedRandom(hash: string): () => number {
  const words = new Uint32Array(4);
  for (let i = 0; i < words.length; i++) {
    words[i] = parseInt(hash.slice(i * 8, i * 8 + 8), 16);
  }
  for (let i = 16; i < 32; i++) {
    const word = i % 4;
    const shift = (3 - word) * 8;
    words[word] ^= parseInt(hash.slice(i * 2, i * 2 + 2), 16) << shift;
  }

  let [a, b, c, d] = words;
  if (!(a | b | c | d)) d = 1;
  return () => {
    const next = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + next) | 0;
    return (next >>> 0) / 4294967296;
  };
}
