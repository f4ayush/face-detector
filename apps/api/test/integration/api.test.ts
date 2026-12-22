import type { IncomingMessage } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BatchDto, ImageDto, UploadResponse } from '@photo-validator/shared';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import { markFailed, processImage } from '../../src/processing/pipeline.js';
import { getBoss, stopBoss } from '../../src/queue/boss.js';
import { JOBS, type ValidateImageJob } from '../../src/queue/jobs.js';
import { batchEventHub } from '../../src/realtime/sse.js';
import { ensureBucket } from '../../src/storage/bootstrap.js';
import { ensureFixtures, fixturePath, type FixtureName } from '../fixtures/generate.js';

/**
 * End-to-end against the real Postgres + S3 containers from docker-compose: the API is driven
 * with supertest and an in-process pg-boss worker runs the same pipeline the worker binary does.
 */
const app = createApp();

async function waitForTerminal(id: string, timeoutMs = 60_000): Promise<ImageDto> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await request(app).get(`/api/images/${id}`).expect(200);
    const img = res.body as ImageDto;
    if (img.status === 'ACCEPTED' || img.status === 'REJECTED' || img.status === 'FAILED')
      return img;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`image ${id} did not reach a terminal state in ${timeoutMs}ms`);
}

async function upload(batchId: string, names: FixtureName[]): Promise<ImageDto[]> {
  let req = request(app).post(`/api/batches/${batchId}/images`);
  for (const name of names) req = req.attach('files', fixturePath(name));
  const res = await req.expect(202);
  return (res.body as UploadResponse).images;
}

describe('photo validation API (integration)', () => {
  let batchId: string;

  beforeAll(async () => {
    await ensureFixtures();
    await ensureBucket();
    const boss = await getBoss();
    await boss.work(
      JOBS.validateImage,
      { localConcurrency: 2, batchSize: 1, pollingIntervalSeconds: 0.5 },
      async ([job]: Array<{ data: ValidateImageJob; retryCount: number }>) => {
        if (!job) return;
        try {
          await processImage(job.data.imageId, job.retryCount + 1);
        } catch (err) {
          await markFailed(job.data.imageId, err);
          throw err;
        }
      },
    );
  });

  afterAll(async () => {
    if (batchId) await prisma.batch.deleteMany({ where: { id: batchId } });
    await batchEventHub.close();
    await stopBoss();
    await prisma.$disconnect();
  });

  it('serves health, readiness and config', async () => {
    await request(app).get('/health').expect(200);
    const ready = await request(app).get('/ready').expect(200);
    expect(ready.body.checks).toEqual({ database: 'ok', storage: 'ok' });
    const cfg = await request(app).get('/api/config').expect(200);
    expect(cfg.body.rules.minImageSide).toBeGreaterThan(0);
  });

  it('creates a batch', async () => {
    const res = await request(app).post('/api/batches').expect(201);
    const batch = res.body as BatchDto;
    expect(batch.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(batch.counts.total).toBe(0);
    batchId = batch.id;
  });

  it('rejects invalid ids and unknown batches', async () => {
    await request(app).get('/api/batches/not-a-uuid').expect(400);
    await request(app).get('/api/batches/00000000-0000-4000-8000-000000000000').expect(404);
    await request(app).post(`/api/batches/${batchId}/images`).expect(400); // no files
  });

  it('refuses non-images and tiny files synchronously, without storing them', async () => {
    const [notImage, tiny] = await upload(batchId, ['notImage', 'tiny']);
    expect(notImage!.status).toBe('REJECTED');
    expect(notImage!.rejectionReason).toBe('INVALID_FORMAT');
    expect(notImage!.thumbnailUrl).toBeNull();
    expect(tiny!.status).toBe('REJECTED');
    expect(tiny!.rejectionReason).toBe('TOO_SMALL');
    const rows = await prisma.image.findMany({ where: { id: { in: [notImage!.id, tiny!.id] } } });
    expect(rows.every((r) => r.originalKey === null)).toBe(true);
  });

  it('accepts a sharp single-face portrait and produces previews', async () => {
    const [queued] = await upload(batchId, ['singleFace']);
    expect(queued!.status).toBe('UPLOADED');
    const done = await waitForTerminal(queued!.id);
    expect(done.status).toBe('ACCEPTED');
    expect(done.faceCount).toBe(1);
    expect(done.faceBox?.width).toBeGreaterThan(100);
    expect(done.blurScore).toBeGreaterThan(35);
    expect(done.width).toBe(600);
    expect(done.thumbnailUrl).toMatch(/^http/);
    expect(done.processedUrl).toMatch(/^http/);
    expect(done.checks?.map((c) => c.name)).toEqual([
      'format',
      'dimensions',
      'faces',
      'blur',
      'similarity',
    ]);
    expect(done.checks?.every((c) => c.passed)).toBe(true);
  });

  it('rejects a near-duplicate of an accepted photo', async () => {
    const [queued] = await upload(batchId, ['nearDuplicate']);
    const done = await waitForTerminal(queued!.id);
    expect(done.status).toBe('REJECTED');
    expect(done.rejectionReason).toBe('TOO_SIMILAR');
    expect(done.rejectionDetail).toContain('distance');
  });

  it('accepts a different person (not similar)', async () => {
    const [queued] = await upload(batchId, ['singleFaceB']);
    const done = await waitForTerminal(queued!.id);
    expect(done.status).toBe('ACCEPTED');
  });

  it('rejects multiple faces, a tiny face, blur, no face and low resolution with the right reasons', async () => {
    const queued = await upload(batchId, ['multiFace', 'smallFace', 'blurry', 'noFace', 'lowRes']);
    const results = await Promise.all(queued.map((q) => waitForTerminal(q.id)));
    const reasons = results.map((r) => r.rejectionReason);
    expect(results.every((r) => r.status === 'REJECTED')).toBe(true);
    expect(reasons).toEqual([
      'MULTIPLE_FACES',
      'FACE_TOO_SMALL',
      'BLURRY',
      'NO_FACE',
      'LOW_RESOLUTION',
    ]);
    // Rejected images still get previews so the UI can show them.
    expect(results[0]!.thumbnailUrl).toMatch(/^http/);
  });

  it('lists images with status filter and cursor pagination, and counts by status', async () => {
    const all = await request(app).get(`/api/batches/${batchId}/images?limit=4`).expect(200);
    expect(all.body.items).toHaveLength(4);
    expect(all.body.nextCursor).toBeTruthy();
    const page2 = await request(app)
      .get(
        `/api/batches/${batchId}/images?limit=4&cursor=${encodeURIComponent(all.body.nextCursor)}`,
      )
      .expect(200);
    const ids = new Set([...all.body.items, ...page2.body.items].map((i: ImageDto) => i.id));
    expect(ids.size).toBe(8);

    const accepted = await request(app)
      .get(`/api/batches/${batchId}/images?status=ACCEPTED`)
      .expect(200);
    expect(accepted.body.items).toHaveLength(2);

    const batch = await request(app).get(`/api/batches/${batchId}`).expect(200);
    expect(batch.body.counts).toMatchObject({ total: 10, accepted: 2, rejected: 8 });
  });

  it('enforces the per-batch limit', async () => {
    const res = await request(app)
      .post(`/api/batches/${batchId}/images`)
      .attach('files', fixturePath('singleFace'))
      .expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('deletes an accepted photo, after which its near-duplicate can be retried and accepted', async () => {
    const list = await request(app).get(`/api/batches/${batchId}/images?limit=100`).expect(200);
    const items = list.body.items as ImageDto[];
    const original = items.find((i) => i.status === 'ACCEPTED' && i.width === 600)!;
    const dup = items.find((i) => i.rejectionReason === 'TOO_SIMILAR')!;

    await request(app).delete(`/api/images/${original.id}`).expect(204);
    await request(app).get(`/api/images/${original.id}`).expect(404);

    const retried = await request(app).post(`/api/images/${dup.id}/retry`).expect(202);
    expect((retried.body as ImageDto).status).toBe('UPLOADED');
    const done = await waitForTerminal(dup.id);
    expect(done.status).toBe('ACCEPTED');
  });

  it('refuses to retry a photo that was never stored', async () => {
    const list = await request(app)
      .get(`/api/batches/${batchId}/images?status=REJECTED`)
      .expect(200);
    const refused = (list.body.items as ImageDto[]).find(
      (i) => i.rejectionReason === 'INVALID_FORMAT',
    )!;
    await request(app).post(`/api/images/${refused.id}/retry`).expect(409);
  });

  it('streams server-sent events for the batch', async () => {
    const res = await request(app)
      .get(`/api/batches/${batchId}/events`)
      .buffer(true)
      .parse((res, cb) => {
        const stream = res as unknown as IncomingMessage;
        let data = '';
        stream.on('data', (chunk: Buffer) => {
          data += chunk.toString();
          if (data.includes('retry: 3000')) {
            stream.destroy();
            cb(null, data);
          }
        });
      })
      .timeout({ response: 5000 });
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.body).toContain('retry: 3000');
  });
});
