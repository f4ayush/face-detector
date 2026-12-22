import type { ImageStatus } from './imageStatus.js';
import type { RejectionReason } from './rejectionReason.js';
import type { AllowedFormat, ValidationRules } from './validationRules.js';

/** One validator's outcome, kept as an audit trail on the image. */
export interface CheckResult {
  name: 'format' | 'dimensions' | 'blur' | 'faces' | 'similarity';
  passed: boolean;
  /** Measured value (e.g. blur variance, face count, hamming distance). */
  value?: number | string | null;
  /** Threshold the value was compared against. */
  threshold?: number | string | null;
  /** Milliseconds the check took. */
  durationMs?: number;
}

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
}

export interface ImageDto {
  id: string;
  batchId: string;
  status: ImageStatus;
  originalFilename: string;
  originalMime: string;
  originalSizeBytes: number;
  format: AllowedFormat | null;
  width: number | null;
  height: number | null;
  blurScore: number | null;
  faceCount: number | null;
  faceBox: FaceBox | null;
  rejectionReason: RejectionReason | null;
  rejectionDetail: string | null;
  checks: CheckResult[] | null;
  attempts: number;
  errorMessage: string | null;
  /** Short-lived presigned URLs. Null until the worker has produced the derivative. */
  thumbnailUrl: string | null;
  processedUrl: string | null;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
}

export interface BatchCounts {
  total: number;
  uploaded: number;
  processing: number;
  accepted: number;
  rejected: number;
  failed: number;
}

export interface BatchDto {
  id: string;
  createdAt: string;
  counts: BatchCounts;
}

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Every file in the request gets a row: valid-looking files come back UPLOADED (queued for
 * the worker); files refused synchronously (bad format, too small) come back REJECTED with
 * a reason and were never written to storage.
 */
export interface UploadResponse {
  images: ImageDto[];
}

export interface ConfigResponse {
  rules: ValidationRules;
  allowedFormats: readonly AllowedFormat[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/** Server-sent event payload on GET /api/batches/:id/events */
export interface ImageUpdatedEvent {
  type: 'image_updated';
  batchId: string;
  imageId: string;
  status: ImageStatus;
}

export interface ImageDeletedEvent {
  type: 'image_deleted';
  batchId: string;
  imageId: string;
}

export type BatchEvent = ImageUpdatedEvent | ImageDeletedEvent;
