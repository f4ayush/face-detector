import type { BatchDto, ImageDto, PaginatedResponse } from '@photo-validator/shared';
import type { ImageStatus } from '@prisma/client';
import { NotFoundError } from '../lib/errors.js';
import * as batchRepo from '../repositories/batch.repo.js';
import * as imageRepo from '../repositories/image.repo.js';
import { toImageDtos } from './image.mapper.js';

export async function createBatch(): Promise<BatchDto> {
  const batch = await batchRepo.createBatch();
  return {
    id: batch.id,
    createdAt: batch.createdAt.toISOString(),
    counts: { total: 0, uploaded: 0, processing: 0, accepted: 0, rejected: 0, failed: 0 },
  };
}

export async function getBatch(id: string): Promise<BatchDto> {
  const batch = await batchRepo.findBatch(id);
  if (!batch) throw new NotFoundError('Batch', id);
  const counts = await batchRepo.countByStatus(id);
  return { id: batch.id, createdAt: batch.createdAt.toISOString(), counts };
}

export async function listImages(params: {
  batchId: string;
  status?: ImageStatus;
  limit: number;
  cursor?: string;
}): Promise<PaginatedResponse<ImageDto>> {
  const batch = await batchRepo.findBatch(params.batchId);
  if (!batch) throw new NotFoundError('Batch', params.batchId);
  const { items, nextCursor } = await imageRepo.listImages(params);
  return { items: await toImageDtos(items), nextCursor };
}
