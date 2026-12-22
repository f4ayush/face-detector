import type { CheckResult, FaceBox, ImageDto, AllowedFormat } from '@photo-validator/shared';
import type { ImageRecord } from '../repositories/image.repo.js';
import { presignGet } from '../storage/storage.service.js';

/** Map a DB row to the public DTO, signing preview URLs. */
export async function toImageDto(img: ImageRecord): Promise<ImageDto> {
  const [thumbnailUrl, processedUrl] = await Promise.all([
    img.thumbnailKey ? presignGet(img.thumbnailKey) : null,
    img.processedKey ? presignGet(img.processedKey) : null,
  ]);
  return {
    id: img.id,
    batchId: img.batchId,
    status: img.status,
    originalFilename: img.originalFilename,
    originalMime: img.originalMime,
    originalSizeBytes: img.originalSizeBytes,
    format: (img.format as AllowedFormat | null) ?? null,
    width: img.width,
    height: img.height,
    blurScore: img.blurScore,
    faceCount: img.faceCount,
    faceBox: (img.faceBox as FaceBox | null) ?? null,
    rejectionReason: img.rejectionReason,
    rejectionDetail: img.rejectionDetail,
    checks: (img.checks as CheckResult[] | null) ?? null,
    attempts: img.attempts,
    errorMessage: img.errorMessage,
    thumbnailUrl,
    processedUrl,
    createdAt: img.createdAt.toISOString(),
    updatedAt: img.updatedAt.toISOString(),
    processedAt: img.processedAt?.toISOString() ?? null,
  };
}

export async function toImageDtos(imgs: ImageRecord[]): Promise<ImageDto[]> {
  return Promise.all(imgs.map(toImageDto));
}
