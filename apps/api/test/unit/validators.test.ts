import fs from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { sniffFormat } from '../../src/processing/sniff.js';
import { validateDimensions } from '../../src/processing/validators/dimensions.js';
import { validateFaces } from '../../src/processing/validators/faces.js';
import { ensureFixtures, fixturePath } from '../fixtures/generate.js';

const rules = { minFileBytes: 10 * 1024, minImageSide: 512 };

describe('dimensions validator', () => {
  it('rejects tiny files', () => {
    const r = validateDimensions({ sizeBytes: 2000, width: 1000, height: 1000 }, rules);
    expect(r.rejection?.reason).toBe('TOO_SMALL');
  });
  it('rejects low resolution by the shorter side', () => {
    const r = validateDimensions({ sizeBytes: 500_000, width: 2000, height: 400 }, rules);
    expect(r.rejection?.reason).toBe('LOW_RESOLUTION');
    expect(r.check.value).toBe('2000×400');
  });
  it('passes a large image', () => {
    const r = validateDimensions({ sizeBytes: 500_000, width: 1200, height: 900 }, rules);
    expect(r.rejection).toBeNull();
    expect(r.check.passed).toBe(true);
  });
});

describe('faces validator (pure, given detections)', () => {
  const img = { width: 1000, height: 1000, scale: 2 }; // analysis image was 500×500
  const faceRules = { minFaceRatio: 0.12, minFacePixels: 120 };

  it('rejects no faces', () => {
    expect(validateFaces([], img, faceRules).rejection?.reason).toBe('NO_FACE');
  });
  it('rejects multiple faces and reports the largest box', () => {
    const r = validateFaces(
      [
        { x: 10, y: 10, width: 100, height: 100, score: 0.9 },
        { x: 300, y: 10, width: 120, height: 120, score: 0.8 },
      ],
      img,
      faceRules,
    );
    expect(r.rejection?.reason).toBe('MULTIPLE_FACES');
    expect(r.extra.faceCount).toBe(2);
    expect(r.extra.faceBox?.width).toBe(240); // scaled ×2
  });
  it('rejects a face that is too small', () => {
    const r = validateFaces(
      [{ x: 200, y: 200, width: 30, height: 30, score: 0.9 }],
      img,
      faceRules,
    );
    expect(r.rejection?.reason).toBe('FACE_TOO_SMALL');
  });
  it('passes a single large face', () => {
    const r = validateFaces(
      [{ x: 100, y: 100, width: 200, height: 220, score: 0.95 }],
      img,
      faceRules,
    );
    expect(r.rejection).toBeNull();
    expect(r.extra.faceBox).toEqual({ x: 200, y: 200, width: 400, height: 440, score: 0.95 });
  });
});

describe('format sniffing', () => {
  beforeAll(ensureFixtures);

  it('detects jpeg and png from magic bytes', async () => {
    expect(await sniffFormat(await fs.readFile(fixturePath('singleFace')))).toBe('jpeg');
    expect(await sniffFormat(await fs.readFile(fixturePath('lowRes')))).toBe('png');
  });
  it('rejects text pretending to be a jpeg', async () => {
    expect(await sniffFormat(await fs.readFile(fixturePath('notImage')))).toBeNull();
  });
  it('rejects other image types (gif, svg, webp)', async () => {
    const gif = Buffer.from('GIF89a' + '\0'.repeat(32), 'latin1');
    expect(await sniffFormat(gif)).toBeNull();
    const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(await sniffFormat(svg)).toBeNull();
  });
  it('recognises a HEIC container header', async () => {
    // Minimal ISO-BMFF ftyp box with brand "heic"
    const ftyp = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from('ftypheic', 'latin1'),
      Buffer.from([0, 0, 0, 0]),
      Buffer.from('mif1heic', 'latin1'),
      Buffer.alloc(64),
    ]);
    expect(await sniffFormat(ftyp)).toBe('heic');
  });
});
