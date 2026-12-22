import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';
import { env } from '../config/env.js';
import { s3 } from './s3.client.js';

export type ObjectKind = 'original' | 'processed' | 'thumb';

/**
 * Keys are built only from server-generated UUIDs and a sniffed extension, so a hostile
 * filename can never influence where an object lands.
 */
export function buildKey(batchId: string, imageId: string, kind: ObjectKind, ext: string): string {
  return `batches/${batchId}/${kind}/${imageId}.${ext}`;
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      // Derivatives are immutable per key, so browsers/CDNs may cache aggressively.
      CacheControl: 'private, max-age=31536000, immutable',
    }),
  );
}

export async function getObjectBuffer(key: string): Promise<Buffer> {
  const res = await s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  if (!res.Body) throw new Error(`Empty body for ${key}`);
  const bytes = await (
    res.Body as Readable & { transformToByteArray(): Promise<Uint8Array> }
  ).transformToByteArray();
  return Buffer.from(bytes);
}

export async function deleteObjects(keys: Array<string | null | undefined>): Promise<void> {
  const present = keys.filter((k): k is string => Boolean(k));
  if (present.length === 0) return;
  await s3.send(
    new DeleteObjectsCommand({
      Bucket: env.S3_BUCKET,
      Delete: { Objects: present.map((Key) => ({ Key })), Quiet: true },
    }),
  );
}

/** Short-lived read URL; the bucket itself is private. */
export async function presignGet(
  key: string,
  ttlSeconds = env.S3_PRESIGN_TTL_SECONDS,
): Promise<string> {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }), {
    expiresIn: ttlSeconds,
  });
}

export async function checkBucket(): Promise<void> {
  await s3.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
}
