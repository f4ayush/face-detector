import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const require = createRequire(import.meta.url);

/**
 * Test fixtures are derived at test time from the MIT-licensed sample photos that ship with
 * @vladmandic/face-api, so no binary assets live in the repo. Each fixture targets one
 * validation rule.
 */
export const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'generated');

export const FIXTURES = {
  singleFace: 'single-face.jpg', // 1 face, sharp, large → ACCEPTED
  singleFaceB: 'single-face-b.jpg', // a different person → ACCEPTED (not similar to A)
  nearDuplicate: 'near-duplicate.jpg', // singleFace re-encoded + resized → TOO_SIMILAR
  multiFace: 'multi-face.jpg', // 3 faces → MULTIPLE_FACES
  smallFace: 'small-face.jpg', // face occupies ~8% of frame → FACE_TOO_SMALL
  blurry: 'blurry.jpg', // singleFace gaussian-blurred → BLURRY
  noFace: 'no-face.jpg', // wall/furniture only → NO_FACE
  lowRes: 'low-res.png', // 300×300 noise PNG (>10 KB) → LOW_RESOLUTION
  tiny: 'tiny.png', // 32×32 → TOO_SMALL (refused synchronously)
  notImage: 'not-an-image.jpg', // text with a .jpg name → INVALID_FORMAT
} as const;

export type FixtureName = keyof typeof FIXTURES;

export function fixturePath(name: FixtureName): string {
  return path.join(FIXTURE_DIR, FIXTURES[name]);
}

function sample(n: number): string {
  return require.resolve(`@vladmandic/face-api/demo/sample${n}.jpg`);
}

let generated: Promise<void> | null = null;

export function ensureFixtures(): Promise<void> {
  generated ??= generate();
  return generated;
}

async function generate(): Promise<void> {
  await fs.mkdir(FIXTURE_DIR, { recursive: true });
  const exists = async (f: string) =>
    fs
      .access(path.join(FIXTURE_DIR, f))
      .then(() => true)
      .catch(() => false);
  if ((await Promise.all(Object.values(FIXTURES).map(exists))).every(Boolean)) return;

  // sample3: three women on a sofa; the middle one's head is roughly x 1050–1400, y 150–600.
  // Keep the crop narrow so the neighbour's face on the right stays out of frame.
  // Scaled to 600px wide so it clears the 512px minimum side.
  const singleFace = await sharp(sample(3))
    .extract({ left: 980, top: 120, width: 500, height: 880 })
    .resize({ width: 600 })
    .jpeg({ quality: 90 })
    .toBuffer();
  await fs.writeFile(fixturePath('singleFace'), singleFace);

  // sample6: four women; the right-most one is roughly x 1400–1920, y 150–1000.
  const singleFaceB = await sharp(sample(6))
    .extract({ left: 1380, top: 120, width: 540, height: 900 })
    .jpeg({ quality: 90 })
    .toBuffer();
  await fs.writeFile(fixturePath('singleFaceB'), singleFaceB);

  await fs.writeFile(
    fixturePath('nearDuplicate'),
    await sharp(singleFace)
      .resize({ width: 630 })
      .modulate({ brightness: 1.05 })
      .jpeg({ quality: 60 })
      .toBuffer(),
  );

  await fs.copyFile(sample(3), fixturePath('multiFace'));

  // Shrink the portrait and paste it onto a big neutral canvas so the face is tiny relative to the frame.
  const smallPortrait = await sharp(singleFace).resize({ width: 220 }).toBuffer();
  await fs.writeFile(
    fixturePath('smallFace'),
    await sharp({ create: { width: 1600, height: 1600, channels: 3, background: '#d9d4cc' } })
      .composite([{ input: smallPortrait, left: 690, top: 640 }])
      .jpeg({ quality: 88 })
      .toBuffer(),
  );

  // sigma 3: clearly out of focus, but the face is still detectable so the BLURRY rule is what fires.
  await fs.writeFile(
    fixturePath('blurry'),
    await sharp(singleFace).blur(3).jpeg({ quality: 90 }).toBuffer(),
  );

  // sample1 top-left corner: wall art only. Upscaled so it clears the resolution rule and
  // reaches the face check.
  await fs.writeFile(
    fixturePath('noFace'),
    await sharp(sample(1))
      .extract({ left: 0, top: 0, width: 400, height: 300 })
      .resize({ width: 1200 })
      .jpeg({ quality: 90 })
      .toBuffer(),
  );

  const noise = Buffer.alloc(300 * 300 * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) % 251;
  await fs.writeFile(
    fixturePath('lowRes'),
    await sharp(noise, { raw: { width: 300, height: 300, channels: 3 } })
      .png({ compressionLevel: 0 })
      .toBuffer(),
  );

  await fs.writeFile(
    fixturePath('tiny'),
    await sharp({ create: { width: 32, height: 32, channels: 3, background: '#3366cc' } })
      .png()
      .toBuffer(),
  );

  await fs.writeFile(
    fixturePath('notImage'),
    Buffer.from('this is definitely not a jpeg\n'.repeat(400)),
  );
}

// Allow `npx tsx test/fixtures/generate.ts` for manual inspection.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  ensureFixtures().then(() => console.log(`fixtures written to ${FIXTURE_DIR}`));
}
