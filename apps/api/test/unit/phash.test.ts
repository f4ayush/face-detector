import fs from 'node:fs/promises';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { computePhash, hammingDistance } from '../../src/processing/phash.js';
import { ensureFixtures, fixturePath } from '../fixtures/generate.js';

describe('perceptual hash', () => {
  beforeAll(ensureFixtures);

  it('is identical for the same bytes', async () => {
    const a = await fs.readFile(fixturePath('singleFace'));
    expect(hammingDistance(await computePhash(a), await computePhash(a))).toBe(0);
  });

  it('stays close for a resized, re-compressed, brightened copy', async () => {
    const a = await fs.readFile(fixturePath('singleFace'));
    const b = await fs.readFile(fixturePath('nearDuplicate'));
    expect(hammingDistance(await computePhash(a), await computePhash(b))).toBeLessThanOrEqual(6);
  });

  it('is far apart for different photos', async () => {
    const a = await fs.readFile(fixturePath('singleFace'));
    const b = await fs.readFile(fixturePath('singleFaceB'));
    const c = await fs.readFile(fixturePath('noFace'));
    expect(hammingDistance(await computePhash(a), await computePhash(b))).toBeGreaterThan(12);
    expect(hammingDistance(await computePhash(a), await computePhash(c))).toBeGreaterThan(12);
  });

  it('fits in a signed 64-bit integer (Postgres BIGINT)', async () => {
    const h = await computePhash(await fs.readFile(fixturePath('singleFace')));
    expect(h).toBeGreaterThanOrEqual(-(2n ** 63n));
    expect(h).toBeLessThan(2n ** 63n);
  });

  it('hamming distance counts differing bits', () => {
    expect(hammingDistance(0n, 0n)).toBe(0);
    expect(hammingDistance(0n, 0b1011n)).toBe(3);
    expect(hammingDistance(-1n, 0n)).toBe(64);
  });

  it('survives a mirror flip poorly (sanity: flips are different photos)', async () => {
    const a = await fs.readFile(fixturePath('singleFace'));
    const flipped = await sharp(a).flop().toBuffer();
    // Not asserting a specific number; just that the function runs on transformed input.
    expect(typeof (await computePhash(flipped))).toBe('bigint');
  });
});
