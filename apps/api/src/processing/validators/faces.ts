import { REJECTION_COPY, type FaceBox } from '@photo-validator/shared';
import type { DetectedFace } from '../faceDetector.js';
import { fail, pass, type ValidatorOutcome } from './types.js';

export interface FaceRules {
  minFaceRatio: number;
  minFacePixels: number;
}

export interface FaceOutcome {
  faceCount: number;
  /** Largest face, scaled to the original image's pixel space. */
  faceBox: FaceBox | null;
}

/**
 * Rules 5 & 6: exactly one face, and it must be reasonably large. `scale` converts from the
 * analysis image's pixels to the original's (analysis is downscaled for speed).
 */
export function validateFaces(
  faces: DetectedFace[],
  image: { width: number; height: number; scale: number },
  rules: FaceRules,
): ValidatorOutcome<FaceOutcome> {
  const faceCount = faces.length;

  if (faceCount === 0) {
    return fail(
      { name: 'faces', value: 0, threshold: 1 },
      { reason: 'NO_FACE', detail: REJECTION_COPY.NO_FACE.hint },
      { faceCount, faceBox: null },
    );
  }

  const largest = faces.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  const faceBox: FaceBox = {
    x: Math.round(largest.x * image.scale),
    y: Math.round(largest.y * image.scale),
    width: Math.round(largest.width * image.scale),
    height: Math.round(largest.height * image.scale),
    score: Math.round(largest.score * 1000) / 1000,
  };

  if (faceCount > 1) {
    return fail(
      { name: 'faces', value: faceCount, threshold: 1 },
      {
        reason: 'MULTIPLE_FACES',
        detail: `${REJECTION_COPY.MULTIPLE_FACES.hint} We found ${faceCount}.`,
      },
      { faceCount, faceBox },
    );
  }

  const faceSide = Math.max(faceBox.width, faceBox.height);
  const shortSide = Math.min(image.width, image.height);
  const ratio = faceSide / shortSide;
  const minSide = Math.max(rules.minFacePixels, Math.round(rules.minFaceRatio * shortSide));

  if (faceSide < minSide) {
    return fail(
      {
        name: 'faces',
        value: `${faceSide}px (${Math.round(ratio * 100)}%)`,
        threshold: `${minSide}px`,
      },
      {
        reason: 'FACE_TOO_SMALL',
        detail: `${REJECTION_COPY.FACE_TOO_SMALL.hint} The face spans ${Math.round(ratio * 100)}% of the frame; we need at least ${Math.round(rules.minFaceRatio * 100)}%.`,
      },
      { faceCount, faceBox },
    );
  }

  return pass(
    {
      name: 'faces',
      value: `1 face, ${faceSide}px (${Math.round(ratio * 100)}%)`,
      threshold: `${minSide}px`,
    },
    { faceCount, faceBox },
  );
}
