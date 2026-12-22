import type { ImageDto } from '@photo-validator/shared';
import { ConflictError, NotFoundError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { enqueueCleanup, enqueueValidation } from '../queue/boss.js';
import { publishBatchEvent } from '../realtime/notify.js';
import * as imageRepo from '../repositories/image.repo.js';
import { toImageDto } from './image.mapper.js';

export async function getImage(id: string): Promise<ImageDto> {
  const img = await imageRepo.findImage(id);
  if (!img) throw new NotFoundError('Image', id);
  return toImageDto(img);
}

/** Delete the row immediately; object deletion runs as a retried background job. */
export async function deleteImage(id: string): Promise<void> {
  const img = await imageRepo.findImage(id);
  if (!img) throw new NotFoundError('Image', id);
  await imageRepo.deleteImage(id);
  const keys = [img.originalKey, img.processedKey, img.thumbnailKey].filter(
    (k): k is string => !!k,
  );
  await enqueueCleanup(keys);
  await publishBatchEvent({ type: 'image_deleted', batchId: img.batchId, imageId: id });
  logger.info({ imageId: id, batchId: img.batchId }, 'image deleted');
}

/** Re-run validation for a rejected or failed image (e.g. after deleting its near-duplicate). */
export async function retryImage(id: string): Promise<ImageDto> {
  const img = await imageRepo.findImage(id);
  if (!img) throw new NotFoundError('Image', id);
  if (img.status !== 'REJECTED' && img.status !== 'FAILED') {
    throw new ConflictError(
      `Image is ${img.status.toLowerCase()}; only rejected or failed images can be retried.`,
    );
  }
  if (!img.originalKey) {
    throw new ConflictError(
      'This file was refused before upload and cannot be retried. Upload it again.',
    );
  }
  const reset = await imageRepo.resetForRetry(id);
  await enqueueValidation(id);
  await publishBatchEvent({
    type: 'image_updated',
    batchId: img.batchId,
    imageId: id,
    status: reset.status,
  });
  return toImageDto(reset);
}
