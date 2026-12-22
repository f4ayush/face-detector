import fs from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { grayscaleRegion } from '../../src/processing/decode.js';
import { laplacianVariance, validateBlur } from '../../src/processing/validators/blur.js';
import { ensureFixtures, fixturePath } from '../fixtures/generate.js';

describe('blur detection', () => {
  beforeAll(ensureFixtures);

  it('scores a sharp photo far above a blurred copy of it', async () => {
    const sharpGray = await grayscaleRegion(
      await fs.readFile(fixturePath('singleFace')),
      null,
      512,
    );
    const blurGray = await grayscaleRegion(await fs.readFile(fixturePath('blurry')), null, 512);
    const s = laplacianVariance(sharpGray);
    const b = laplacianVariance(blurGray);
    expect(s).toBeGreaterThan(b * 5);
  });

  it('passes the sharp photo and fails the blurred one at the default threshold', async () => {
    // Region ≈ the padded face crop the pipeline would use for this fixture.
    const face = { left: 96, top: 72, width: 408, height: 504 };
    const sharpGray = await grayscaleRegion(
      await fs.readFile(fixturePath('singleFace')),
      face,
      256,
    );
    const blurGray = await grayscaleRegion(await fs.readFile(fixturePath('blurry')), face, 256);
    expect(validateBlur(sharpGray, 35).rejection).toBeNull();
    const rejected = validateBlur(blurGray, 35);
    expect(rejected.rejection?.reason).toBe('BLURRY');
    expect(rejected.check.name).toBe('blur');
    expect(rejected.check.passed).toBe(false);
  });

  it('returns 0 for a flat image', () => {
    const flat = { data: Buffer.alloc(64 * 64, 128), width: 64, height: 64, channels: 1 as const };
    expect(laplacianVariance(flat)).toBe(0);
  });

  it('rejects non-grayscale input', () => {
    const rgb = { data: Buffer.alloc(4 * 4 * 3), width: 4, height: 4, channels: 3 as const };
    expect(() => laplacianVariance(rgb)).toThrow();
  });
});
