/**
 * Print what the pipeline measures for one or more image files, without touching the DB or
 * storage. Handy for tuning thresholds against your own photos:
 *
 *   npm run inspect -w apps/api -- path/to/photo1.jpg path/to/photo2.heic
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { validationRules } from '../src/config/env.js';
import { decodeImage, grayscaleRegion } from '../src/processing/decode.js';
import { detectFaces } from '../src/processing/faceDetector.js';
import { computePhash, hammingDistance } from '../src/processing/phash.js';
import { sniffFormat } from '../src/processing/sniff.js';
import { laplacianVariance } from '../src/processing/validators/blur.js';
import { validateFaces } from '../src/processing/validators/faces.js';

async function main(files: string[]) {
  if (files.length === 0) {
    console.error('usage: inspect <image> [image...]');
    process.exit(1);
  }
  const hashes: Array<{ name: string; hash: bigint }> = [];
  for (const file of files) {
    const name = path.basename(file);
    const buf = await fs.readFile(file);
    const format = await sniffFormat(buf);
    if (!format) {
      console.log(`${name}: not a supported image`);
      continue;
    }
    const decoded = await decodeImage(buf, format);
    const scale = decoded.width / decoded.analysis.width;
    const faces = await detectFaces(decoded.analysis, validationRules.faceMinConfidence);
    const faceOutcome = validateFaces(
      faces,
      { width: decoded.width, height: decoded.height, scale },
      validationRules,
    );
    const box = faceOutcome.extra.faceBox;

    const wholeGray = await grayscaleRegion(decoded.processed, null, 512);
    const wholeBlur = laplacianVariance(wholeGray);
    let faceBlur: number | null = null;
    if (box) {
      const pad = 0.25;
      const left = Math.max(0, Math.floor(box.x - box.width * pad));
      const top = Math.max(0, Math.floor(box.y - box.height * pad));
      const right = Math.min(decoded.width, Math.ceil(box.x + box.width * (1 + pad)));
      const bottom = Math.min(decoded.height, Math.ceil(box.y + box.height * (1 + pad)));
      const faceGray = await grayscaleRegion(
        decoded.processed,
        { left, top, width: right - left, height: bottom - top },
        512,
      );
      faceBlur = laplacianVariance(faceGray);
    }
    const hash = await computePhash(decoded.processed);
    hashes.push({ name, hash });

    console.log(
      [
        name.padEnd(22),
        format.padEnd(4),
        `${decoded.width}x${decoded.height}`.padEnd(10),
        `${(buf.length / 1024).toFixed(0)}KB`.padEnd(7),
        `faces=${faces.length}`.padEnd(8),
        box
          ? `face=${Math.max(box.width, box.height)}px/${Math.round((Math.max(box.width, box.height) / Math.min(decoded.width, decoded.height)) * 100)}%`.padEnd(
              16,
            )
          : ''.padEnd(16),
        `blur(whole)=${wholeBlur.toFixed(1)}`.padEnd(20),
        faceBlur === null ? '' : `blur(face)=${faceBlur.toFixed(1)}`,
        faceOutcome.rejection ? `→ ${faceOutcome.rejection.reason}` : '',
      ].join(' '),
    );
  }
  if (hashes.length > 1) {
    console.log('\npHash hamming distances:');
    for (let i = 0; i < hashes.length; i++)
      for (let j = i + 1; j < hashes.length; j++)
        console.log(
          `  ${hashes[i]!.name} ↔ ${hashes[j]!.name}: ${hammingDistance(hashes[i]!.hash, hashes[j]!.hash)}`,
        );
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err);
  process.exit(1);
});
