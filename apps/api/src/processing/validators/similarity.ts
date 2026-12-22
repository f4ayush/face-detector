import { REJECTION_COPY } from '@photo-validator/shared';
import { prisma } from '../../db/prisma.js';
import { fail, pass, type ValidatorOutcome } from './types.js';

export interface SimilarityOutcome {
  phash: bigint;
  nearest: { imageId: string; distance: number } | null;
}

/**
 * Rule 3: reject images too similar to an existing one in the same batch.
 *
 * Runs in one transaction under a per-batch advisory lock, and only records this image's
 * hash when it passes. Two near-duplicates processed concurrently therefore serialise: the
 * second one sees the first's hash and is rejected. The distance is computed in Postgres
 * with bit_count((a # b)::bit(64)) over the (batch_id, phash) index — no hashes are shipped
 * to the application.
 */
export async function validateSimilarity(
  input: { imageId: string; batchId: string; phash: bigint },
  maxDistance: number,
): Promise<ValidatorOutcome<SimilarityOutcome>> {
  const nearest = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.batchId}))`;

    const rows = await tx.$queryRaw<Array<{ id: string; distance: number }>>`
      SELECT id::text AS id,
             bit_count((phash # ${input.phash}::bigint)::bit(64))::int AS distance
      FROM images
      WHERE batch_id = ${input.batchId}::uuid
        AND id <> ${input.imageId}::uuid
        AND phash IS NOT NULL
        AND status IN ('ACCEPTED', 'PROCESSING')
      ORDER BY distance ASC
      LIMIT 1
    `;
    const match = rows[0] ?? null;

    if (!match || match.distance > maxDistance) {
      // Passing: publish our hash so later images are compared against it.
      await tx.image.update({ where: { id: input.imageId }, data: { phash: input.phash } });
    }
    return match ? { imageId: match.id, distance: match.distance } : null;
  });

  const check = {
    name: 'similarity' as const,
    value: nearest ? nearest.distance : null,
    threshold: maxDistance,
  };

  if (nearest && nearest.distance <= maxDistance) {
    return fail(
      check,
      {
        reason: 'TOO_SIMILAR',
        detail: `${REJECTION_COPY.TOO_SIMILAR.hint} (match: ${nearest.imageId.slice(0, 8)}, distance ${nearest.distance}/64)`,
      },
      { phash: input.phash, nearest },
    );
  }
  return pass(check, { phash: input.phash, nearest });
}
