import type { CheckResult, FaceBox } from '@photo-validator/shared';
import { Prisma } from '@prisma/client';
import { env, validationRules } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { publishBatchEvent } from '../realtime/notify.js';
import * as imageRepo from '../repositories/image.repo.js';
import { buildKey, getObjectBuffer, putObject } from '../storage/storage.service.js';
import { decodeImage, grayscaleRegion } from './decode.js';
import { detectFaces } from './faceDetector.js';
import { computePhash } from './phash.js';
import { validateBlur } from './validators/blur.js';
import { validateDimensions } from './validators/dimensions.js';
import { validateFaces } from './validators/faces.js';
import { validateSimilarity } from './validators/similarity.js';
import type { Rejection } from './validators/types.js';

/** Longest side the face crop is resized to before measuring sharpness. */
export const BLUR_SAMPLE_SIDE = 256;

interface Metrics {
  width?: number;
  height?: number;
  blurScore?: number;
  faceCount?: number;
  faceBox?: FaceBox | null;
  processedKey?: string;
  thumbnailKey?: string;
}

async function timed<T>(fn: () => Promise<T> | T): Promise<[T, number]> {
  const t0 = performance.now();
  const result = await fn();
  return [result, Math.round(performance.now() - t0)];
}

/**
 * Validate one uploaded image end to end. Order is cheapest-first and each failure
 * short-circuits, but every check that ran is kept in `checks` for the UI/audit trail:
 *
 *   decode → dimensions → faces → blur (on the face crop) → similarity
 *
 * Blur is measured on the face region rather than the whole frame so a portrait with a
 * deliberately soft background is judged on the face, which is what matters here. Skin has
 * little texture, so the face-crop score is naturally lower than a whole-frame score; the
 * default threshold (35 at 256px) was calibrated on sharp vs. gaussian-blurred portraits.
 */
export async function processImage(imageId: string, attempt: number): Promise<void> {
  const image = await imageRepo.findImage(imageId);
  if (!image) {
    logger.warn({ imageId }, 'image vanished before processing; skipping');
    return;
  }
  if (!image.originalKey || !image.format) {
    logger.warn({ imageId }, 'image has no stored original; skipping');
    return;
  }

  await imageRepo.updateImage(imageId, { status: 'PROCESSING', attempts: attempt });
  await publishBatchEvent({
    type: 'image_updated',
    batchId: image.batchId,
    imageId,
    status: 'PROCESSING',
  });

  const checks: CheckResult[] = [{ name: 'format', passed: true, value: image.format }];
  const metrics: Metrics = {};

  const original = await getObjectBuffer(image.originalKey);
  const [decoded, decodeMs] = await timed(() =>
    decodeImage(original, image.format as 'jpeg' | 'png' | 'heic'),
  );
  metrics.width = decoded.width;
  metrics.height = decoded.height;

  // Store derivatives first so even a rejected image has a preview in the UI.
  metrics.processedKey = buildKey(image.batchId, imageId, 'processed', 'jpg');
  metrics.thumbnailKey = buildKey(image.batchId, imageId, 'thumb', 'jpg');
  await Promise.all([
    putObject(metrics.processedKey, decoded.processed, 'image/jpeg'),
    putObject(metrics.thumbnailKey, decoded.thumbnail, 'image/jpeg'),
  ]);
  logger.debug({ imageId, decodeMs, w: decoded.width, h: decoded.height }, 'decoded');

  // 1. Size / resolution
  const dims = validateDimensions(
    { sizeBytes: image.originalSizeBytes, width: decoded.width, height: decoded.height },
    validationRules,
  );
  checks.push(dims.check);
  let rejection: Rejection | null = dims.rejection;

  // 2. Faces (count + size)
  if (!rejection) {
    const scale = decoded.width / decoded.analysis.width;
    const [faces, ms] = await timed(() =>
      detectFaces(decoded.analysis, validationRules.faceMinConfidence),
    );
    const outcome = validateFaces(
      faces,
      { width: decoded.width, height: decoded.height, scale },
      validationRules,
    );
    checks.push({ ...outcome.check, durationMs: ms });
    metrics.faceCount = outcome.extra.faceCount;
    metrics.faceBox = outcome.extra.faceBox;
    rejection = outcome.rejection;
  }

  // 3. Blur, on the face crop (padded 25%) normalised to BLUR_SAMPLE_SIDE px so scores are
  //    comparable regardless of photo resolution or how close the face is.
  if (!rejection) {
    const region = metrics.faceBox
      ? paddedRegion(metrics.faceBox, decoded.width, decoded.height, 0.25)
      : null;
    const [gray, ms] = await timed(() =>
      grayscaleRegion(decoded.processed, region, BLUR_SAMPLE_SIDE),
    );
    const outcome = validateBlur(gray, validationRules.blurThreshold);
    checks.push({ ...outcome.check, durationMs: ms });
    metrics.blurScore = outcome.extra.blurScore;
    rejection = outcome.rejection;
  }

  // 4. Near-duplicate detection within the batch
  if (!rejection) {
    const [phash, hashMs] = await timed(() => computePhash(decoded.processed));
    const [outcome, ms] = await timed(() =>
      validateSimilarity(
        { imageId, batchId: image.batchId, phash },
        validationRules.phashMaxDistance,
      ),
    );
    checks.push({ ...outcome.check, durationMs: hashMs + ms });
    rejection = outcome.rejection;
  }

  const status = rejection ? 'REJECTED' : 'ACCEPTED';
  await imageRepo.updateImage(imageId, {
    status,
    width: metrics.width,
    height: metrics.height,
    blurScore: metrics.blurScore ?? null,
    faceCount: metrics.faceCount ?? null,
    faceBox:
      metrics.faceBox === undefined
        ? undefined
        : metrics.faceBox === null
          ? Prisma.DbNull
          : (metrics.faceBox as unknown as Prisma.InputJsonValue),
    processedKey: metrics.processedKey,
    thumbnailKey: metrics.thumbnailKey,
    rejectionReason: rejection?.reason ?? null,
    rejectionDetail: rejection?.detail ?? null,
    checks: checks as unknown as Prisma.InputJsonValue,
    errorMessage: null,
    processedAt: new Date(),
  });
  await publishBatchEvent({ type: 'image_updated', batchId: image.batchId, imageId, status });
  logger.info(
    { imageId, status, reason: rejection?.reason, checks: checks.length },
    'image processed',
  );
}

/** Record a terminal failure (after retries are exhausted) so the UI can offer a retry. */
export async function markFailed(imageId: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const image = await imageRepo.findImage(imageId);
  if (!image) return;
  await imageRepo.updateImage(imageId, {
    status: 'FAILED',
    errorMessage: message.slice(0, 1000),
    processedAt: new Date(),
  });
  await publishBatchEvent({
    type: 'image_updated',
    batchId: image.batchId,
    imageId,
    status: 'FAILED',
  });
}

function paddedRegion(box: FaceBox, imgW: number, imgH: number, pad: number) {
  const px = box.width * pad;
  const py = box.height * pad;
  const left = Math.max(0, Math.floor(box.x - px));
  const top = Math.max(0, Math.floor(box.y - py));
  const right = Math.min(imgW, Math.ceil(box.x + box.width + px));
  const bottom = Math.min(imgH, Math.ceil(box.y + box.height + py));
  return { left, top, width: Math.max(3, right - left), height: Math.max(3, bottom - top) };
}

export const retryLimit = env.JOB_RETRY_LIMIT;
