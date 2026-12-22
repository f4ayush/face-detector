import { Prisma, type ImageStatus } from '@prisma/client';
import { prisma } from '../db/prisma.js';

export type ImageRecord = Prisma.ImageGetPayload<Record<string, never>>;

export interface ListImagesParams {
  batchId: string;
  status?: ImageStatus;
  limit: number;
  /** Opaque cursor: "<createdAt ISO>|<id>" of the last item seen. */
  cursor?: string;
}

export function encodeCursor(img: Pick<ImageRecord, 'createdAt' | 'id'>): string {
  return Buffer.from(`${img.createdAt.toISOString()}|${img.id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
  try {
    const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!iso || !id) return null;
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime())) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

/**
 * Keyset pagination on (created_at, id): stable under concurrent inserts and O(log n)
 * regardless of page depth, unlike OFFSET. Backed by the (batch_id, created_at, id) index.
 */
export async function listImages({ batchId, status, limit, cursor }: ListImagesParams) {
  const after = cursor ? decodeCursor(cursor) : null;
  const where: Prisma.ImageWhereInput = {
    batchId,
    ...(status ? { status } : {}),
    ...(after
      ? {
          OR: [
            { createdAt: { gt: after.createdAt } },
            { createdAt: after.createdAt, id: { gt: after.id } },
          ],
        }
      : {}),
  };
  const rows = await prisma.image.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
  });
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return { items, nextCursor: hasMore && last ? encodeCursor(last) : null };
}

export async function findImage(id: string) {
  return prisma.image.findUnique({ where: { id } });
}

export async function countImagesInBatch(batchId: string): Promise<number> {
  return prisma.image.count({ where: { batchId } });
}

export async function createImage(data: Prisma.ImageUncheckedCreateInput) {
  return prisma.image.create({ data });
}

export async function updateImage(id: string, data: Prisma.ImageUncheckedUpdateInput) {
  return prisma.image.update({ where: { id }, data });
}

export async function deleteImage(id: string) {
  return prisma.image.delete({ where: { id } });
}

/** Reset an image so it can run through the pipeline again. */
export async function resetForRetry(id: string) {
  return prisma.image.update({
    where: { id },
    data: {
      status: 'UPLOADED',
      rejectionReason: null,
      rejectionDetail: null,
      errorMessage: null,
      checks: Prisma.DbNull,
      processedAt: null,
    },
  });
}
