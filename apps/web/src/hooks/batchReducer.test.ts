import { describe, expect, it } from 'vitest';
import type { ImageDto } from '@photo-validator/shared';
import {
  batchReducer,
  bucketOf,
  countSlotsUsed,
  initialState,
  selectBuckets,
  type UploadItem,
} from './batchReducer';

function localItem(id: string, over: Partial<UploadItem> = {}): UploadItem {
  return {
    clientId: id,
    phase: 'validating',
    fileName: `${id}.jpg`,
    fileSize: 50_000,
    format: null,
    localPreviewUrl: null,
    progress: 0,
    clientReason: null,
    clientMessage: null,
    image: null,
    addedAt: 1,
    ...over,
  };
}

function dto(id: string, over: Partial<ImageDto> = {}): ImageDto {
  return {
    id,
    batchId: 'b',
    status: 'UPLOADED',
    originalFilename: `${id}.jpg`,
    originalMime: 'image/jpeg',
    originalSizeBytes: 50_000,
    format: 'jpeg',
    width: null,
    height: null,
    blurScore: null,
    faceCount: null,
    faceBox: null,
    rejectionReason: null,
    rejectionDetail: null,
    checks: null,
    attempts: 0,
    errorMessage: null,
    thumbnailUrl: null,
    processedUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    processedAt: null,
    ...over,
  };
}

describe('batchReducer', () => {
  it('walks a file through validation, upload and server processing', () => {
    let s = batchReducer(initialState, { type: 'files_added', items: [localItem('a')] });
    expect(bucketOf(s.items.a!)).toBe('processing');

    s = batchReducer(s, { type: 'client_validated', clientId: 'a', format: 'jpeg' });
    expect(s.items.a!.phase).toBe('uploading');

    s = batchReducer(s, { type: 'upload_progress', clientIds: ['a'], progress: 0.5 });
    expect(s.items.a!.progress).toBe(0.5);

    s = batchReducer(s, { type: 'upload_done', clientIds: ['a'], images: [dto('img-a')] });
    expect(s.items.a!.phase).toBe('server');
    expect(s.items.a!.image?.id).toBe('img-a');
    expect(bucketOf(s.items.a!)).toBe('processing');

    s = batchReducer(s, { type: 'image_updated', image: dto('img-a', { status: 'ACCEPTED' }) });
    expect(bucketOf(s.items.a!)).toBe('accepted');
  });

  it('puts client-side rejections straight into the rejected bucket and frees their slot', () => {
    let s = batchReducer(initialState, {
      type: 'files_added',
      items: [localItem('a'), localItem('b')],
    });
    s = batchReducer(s, {
      type: 'client_rejected',
      clientId: 'a',
      reason: 'INVALID_FORMAT',
      message: 'nope',
      format: null,
    });
    const buckets = selectBuckets(s);
    expect(buckets.rejected.map((i) => i.clientId)).toEqual(['a']);
    expect(buckets.processing.map((i) => i.clientId)).toEqual(['b']);
    expect(countSlotsUsed(s)).toBe(1);
  });

  it('merges server rows without duplicating tiles it already knows', () => {
    let s = batchReducer(initialState, {
      type: 'files_added',
      items: [localItem('a', { localPreviewUrl: 'blob:x' })],
    });
    s = batchReducer(s, { type: 'upload_done', clientIds: ['a'], images: [dto('img-a')] });
    s = batchReducer(s, {
      type: 'server_images_loaded',
      images: [
        dto('img-a', { status: 'PROCESSING' }),
        dto('img-z', { status: 'REJECTED', rejectionReason: 'BLURRY' }),
      ],
    });
    expect(s.order).toHaveLength(2);
    expect(s.items.a!.image?.status).toBe('PROCESSING');
    expect(s.items.a!.localPreviewUrl).toBe('blob:x'); // preserved
    expect(bucketOf(s.items['srv-img-z']!)).toBe('rejected');
  });

  it('removes items by image id and by client id', () => {
    let s = batchReducer(initialState, {
      type: 'server_images_loaded',
      images: [dto('img-1'), dto('img-2')],
    });
    s = batchReducer(s, { type: 'image_removed', imageId: 'img-1' });
    expect(s.order).toEqual(['srv-img-2']);
    s = batchReducer(s, { type: 'item_removed', clientId: 'srv-img-2' });
    expect(s.order).toEqual([]);
  });

  it('treats FAILED as rejected (so the user sees a retry) and keeps UPLOADED/PROCESSING in progress', () => {
    expect(
      bucketOf(localItem('x', { phase: 'server', image: dto('i', { status: 'FAILED' }) })),
    ).toBe('rejected');
    expect(
      bucketOf(localItem('x', { phase: 'server', image: dto('i', { status: 'PROCESSING' }) })),
    ).toBe('processing');
    expect(bucketOf(localItem('x', { phase: 'upload_failed' }))).toBe('rejected');
  });
});
