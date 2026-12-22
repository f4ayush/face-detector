import { REJECTION_COPY } from '@photo-validator/shared';
import { fail, pass, type ValidatorOutcome } from './types.js';

export interface DimensionRules {
  minFileBytes: number;
  minImageSide: number;
}

/**
 * Rule 1: reject images that are too small in file size or resolution.
 * Both the raw byte count and the shorter pixel side must clear their minimums.
 */
export function validateDimensions(
  input: { sizeBytes: number; width: number; height: number },
  rules: DimensionRules,
): ValidatorOutcome {
  const shortSide = Math.min(input.width, input.height);

  if (input.sizeBytes < rules.minFileBytes) {
    return fail(
      { name: 'dimensions', value: input.sizeBytes, threshold: rules.minFileBytes },
      {
        reason: 'TOO_SMALL',
        detail: `${REJECTION_COPY.TOO_SMALL.hint} (${Math.round(input.sizeBytes / 1024)} KB)`,
      },
      {},
    );
  }

  if (shortSide < rules.minImageSide) {
    return fail(
      {
        name: 'dimensions',
        value: `${input.width}×${input.height}`,
        threshold: rules.minImageSide,
      },
      {
        reason: 'LOW_RESOLUTION',
        detail: `${REJECTION_COPY.LOW_RESOLUTION.hint} This one is ${input.width}×${input.height}; the shorter side must be at least ${rules.minImageSide}px.`,
      },
      {},
    );
  }

  return pass(
    { name: 'dimensions', value: `${input.width}×${input.height}`, threshold: rules.minImageSide },
    {},
  );
}
