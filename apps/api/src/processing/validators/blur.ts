import { REJECTION_COPY } from '@photo-validator/shared';
import type { RawImage } from '../decode.js';
import { fail, pass, type ValidatorOutcome } from './types.js';

/**
 * Variance of the Laplacian: the classic focus measure. A sharp image has strong, varied
 * second derivatives (edges); a blurred one is smooth, so the variance collapses.
 * Computed in signed arithmetic on grayscale pixels (an image-library convolve would clip
 * negative responses to 0 and halve the signal).
 */
export function laplacianVariance(img: RawImage): number {
  if (img.channels !== 1) throw new Error('laplacianVariance expects grayscale input');
  const { data, width: w, height: h } = img;
  if (w < 3 || h < 3) return 0;

  const n = (w - 2) * (h - 2);
  let sum = 0;
  let sumSq = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const lap =
        4 * (data[i] ?? 0) -
        (data[i - 1] ?? 0) -
        (data[i + 1] ?? 0) -
        (data[i - w] ?? 0) -
        (data[i + w] ?? 0);
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Rule 4: reject blurry images. `gray` is the face crop when a face exists, else the whole image. */
export function validateBlur(
  gray: RawImage,
  threshold: number,
): ValidatorOutcome<{ blurScore: number }> {
  const score = Math.round(laplacianVariance(gray) * 100) / 100;
  const check = { name: 'blur' as const, value: score, threshold };
  if (score < threshold) {
    return fail(
      check,
      { reason: 'BLURRY', detail: REJECTION_COPY.BLURRY.hint },
      { blurScore: score },
    );
  }
  return pass(check, { blurScore: score });
}
