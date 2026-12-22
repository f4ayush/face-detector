import fs from 'node:fs/promises';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeImage } from '../../src/processing/decode.js';
import { ensureFixtures, fixturePath } from '../fixtures/generate.js';

describe('decodeImage', () => {
  beforeAll(ensureFixtures);

  it('produces a normalised JPEG, a thumbnail and a downscaled analysis buffer', async () => {
    const decoded = await decodeImage(await fs.readFile(fixturePath('singleFace')), 'jpeg');
    expect(decoded.width).toBe(600);
    expect(decoded.height).toBe(1056);

    const processedMeta = await sharp(decoded.processed).metadata();
    expect(processedMeta.format).toBe('jpeg');
    expect(processedMeta.exif).toBeUndefined(); // metadata stripped

    const thumbMeta = await sharp(decoded.thumbnail).metadata();
    expect(Math.max(thumbMeta.width!, thumbMeta.height!)).toBeLessThanOrEqual(400);

    expect(Math.max(decoded.analysis.width, decoded.analysis.height)).toBeLessThanOrEqual(640);
    expect(decoded.analysis.channels).toBe(3);
    expect(decoded.analysis.data.length).toBe(decoded.analysis.width * decoded.analysis.height * 3);
  });

  it('applies EXIF orientation', async () => {
    // Build a 300×200 image tagged as rotated 90° (orientation 6); decoded output must be 200×300.
    const rotated = await sharp({
      create: { width: 300, height: 200, channels: 3, background: '#888' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const decoded = await decodeImage(rotated, 'jpeg');
    expect([decoded.width, decoded.height]).toEqual([200, 300]);
  });

  it('flattens PNG transparency onto white', async () => {
    const png = await sharp({
      create: { width: 600, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const decoded = await decodeImage(png, 'png');
    const { data } = await sharp(decoded.processed).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(240);
  });

  it('refuses decompression bombs', async () => {
    // 9000×9000 = 81 MP > 50 MP limit, but only a few KB on disk.
    const bomb = await sharp({
      create: { width: 9000, height: 9000, channels: 3, background: '#fff' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await expect(decodeImage(bomb, 'png')).rejects.toThrow();
  });
});
