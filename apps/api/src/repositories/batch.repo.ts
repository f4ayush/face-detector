import type { BatchCounts } from '@photo-validator/shared';
import { prisma } from '../db/prisma.js';

export async function createBatch() {
  return prisma.batch.create({ data: {} });
}

export async function findBatch(id: string) {
  return prisma.batch.findUnique({ where: { id } });
}

/** One grouped query instead of five COUNTs. Uses the (batch_id, status) index. */
export async function countByStatus(batchId: string): Promise<BatchCounts> {
  const rows = await prisma.image.groupBy({
    by: ['status'],
    where: { batchId },
    _count: { _all: true },
  });
  const counts: BatchCounts = {
    total: 0,
    uploaded: 0,
    processing: 0,
    accepted: 0,
    rejected: 0,
    failed: 0,
  };
  for (const row of rows) {
    const n = row._count._all;
    counts.total += n;
    switch (row.status) {
      case 'UPLOADED':
        counts.uploaded = n;
        break;
      case 'PROCESSING':
        counts.processing = n;
        break;
      case 'ACCEPTED':
        counts.accepted = n;
        break;
      case 'REJECTED':
        counts.rejected = n;
        break;
      case 'FAILED':
        counts.failed = n;
        break;
    }
  }
  return counts;
}
