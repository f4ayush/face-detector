import sharp from 'sharp';

const SIZE = 32;
const LOW = 8;

/**
 * DCT-based perceptual hash (pHash). Robust to resizing, re-compression, small colour and
 * brightness changes; two near-identical photos differ in only a few of the 64 bits.
 *
 *  1. grayscale, resize to 32×32 (fill, ignoring aspect)
 *  2. 2-D DCT-II
 *  3. keep the 8×8 lowest-frequency block
 *  4. each bit = coefficient > median (DC term excluded from the median)
 */
export async function computePhash(image: Buffer): Promise<bigint> {
  const { data } = await sharp(image, { limitInputPixels: 50_000_000 })
    .grayscale()
    .resize(SIZE, SIZE, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = new Float64Array(SIZE * SIZE);
  for (let i = 0; i < pixels.length; i++) pixels[i] = data[i] ?? 0;

  const dct = dct2d(pixels, SIZE);

  const low: number[] = [];
  for (let y = 0; y < LOW; y++) for (let x = 0; x < LOW; x++) low.push(dct[y * SIZE + x] ?? 0);

  const sorted = low.slice(1).sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const median = ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;

  let hash = 0n;
  for (let i = 0; i < low.length; i++) {
    hash <<= 1n;
    if ((low[i] ?? 0) > median) hash |= 1n;
  }
  // Postgres BIGINT is signed; store the same 64 bits as a signed value.
  return BigInt.asIntN(64, hash);
}

/** Number of differing bits between two 64-bit hashes (0 = identical, 64 = opposite). */
export function hammingDistance(a: bigint, b: bigint): number {
  let x = BigInt.asUintN(64, a ^ b);
  let count = 0;
  while (x) {
    x &= x - 1n;
    count++;
  }
  return count;
}

/** Separable 2-D DCT-II with precomputed cosine table; 32×32 is tiny so clarity beats FFT speed. */
function dct2d(input: Float64Array, n: number): Float64Array {
  const cos = new Float64Array(n * n);
  for (let u = 0; u < n; u++)
    for (let x = 0; x < n; x++) cos[u * n + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * n));

  const rows = new Float64Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let u = 0; u < n; u++) {
      let sum = 0;
      for (let x = 0; x < n; x++) sum += (input[y * n + x] ?? 0) * (cos[u * n + x] ?? 0);
      rows[y * n + u] = sum;
    }
  }

  const out = new Float64Array(n * n);
  for (let u = 0; u < n; u++) {
    for (let v = 0; v < n; v++) {
      let sum = 0;
      for (let y = 0; y < n; y++) sum += (rows[y * n + u] ?? 0) * (cos[v * n + y] ?? 0);
      out[v * n + u] = sum;
    }
  }
  return out;
}
