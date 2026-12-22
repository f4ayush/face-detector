import fs from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeImage } from '../../src/processing/decode.js';
import { detectFaces } from '../../src/processing/faceDetector.js';
import { ensureFixtures, fixturePath } from '../fixtures/generate.js';

/** Real model inference; slower (~1-3 s per image on CPU/WASM). */
describe('face detector (model inference)', () => {
  beforeAll(ensureFixtures);

  it('finds exactly one face in the portrait crop', async () => {
    const decoded = await decodeImage(await fs.readFile(fixturePath('singleFace')), 'jpeg');
    const faces = await detectFaces(decoded.analysis, 0.5);
    expect(faces.length).toBe(1);
    expect(faces[0]!.width).toBeGreaterThan(decoded.analysis.width * 0.2);
  });

  it('finds several faces in the group photo', async () => {
    const decoded = await decodeImage(await fs.readFile(fixturePath('multiFace')), 'jpeg');
    const faces = await detectFaces(decoded.analysis, 0.5);
    expect(faces.length).toBeGreaterThanOrEqual(2);
  });

  it('finds no face in furniture', async () => {
    const decoded = await decodeImage(await fs.readFile(fixturePath('noFace')), 'jpeg');
    const faces = await detectFaces(decoded.analysis, 0.5);
    expect(faces.length).toBe(0);
  });
});
