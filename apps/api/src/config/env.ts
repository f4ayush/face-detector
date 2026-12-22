import { z } from 'zod';
import type { ValidationRules } from '@photo-validator/shared';

const booleanish = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes'].includes(v.toLowerCase())));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().min(1).default('photos'),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: booleanish.default(true),
  S3_PRESIGN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(7 * 24 * 3600)
    .default(900),

  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(20 * 1024 * 1024),
  MAX_FILES_PER_REQUEST: z.coerce.number().int().min(1).max(50).default(10),
  MAX_IMAGES_PER_BATCH: z.coerce.number().int().min(1).max(500).default(10),

  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
  JOB_RETRY_LIMIT: z.coerce.number().int().min(0).max(10).default(3),
  FACE_MODEL: z.enum(['ssd_mobilenetv1', 'tiny_face_detector']).default('ssd_mobilenetv1'),

  MIN_FILE_BYTES: z.coerce
    .number()
    .int()
    .min(0)
    .default(10 * 1024),
  MIN_IMAGE_SIDE: z.coerce.number().int().min(1).default(512),
  BLUR_THRESHOLD: z.coerce.number().min(0).default(35),
  FACE_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.5),
  MIN_FACE_RATIO: z.coerce.number().min(0).max(1).default(0.12),
  MIN_FACE_PIXELS: z.coerce.number().int().min(0).default(120),
  PHASH_MAX_DISTANCE: z.coerce.number().int().min(0).max(64).default(10),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env: Env = loadEnv();

export const corsOrigins: string[] = env.CORS_ORIGINS.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/** Effective validation thresholds, exposed to the web app via GET /api/config. */
export const validationRules: ValidationRules = {
  maxUploadBytes: env.MAX_UPLOAD_BYTES,
  maxImagesPerBatch: env.MAX_IMAGES_PER_BATCH,
  minFileBytes: env.MIN_FILE_BYTES,
  minImageSide: env.MIN_IMAGE_SIDE,
  blurThreshold: env.BLUR_THRESHOLD,
  faceMinConfidence: env.FACE_MIN_CONFIDENCE,
  minFaceRatio: env.MIN_FACE_RATIO,
  minFacePixels: env.MIN_FACE_PIXELS,
  phashMaxDistance: env.PHASH_MAX_DISTANCE,
};

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
