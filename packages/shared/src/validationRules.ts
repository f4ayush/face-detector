/**
 * Formats the system accepts. The server decides by sniffing magic bytes, never by
 * trusting the client-reported MIME type or file extension.
 */
export const ALLOWED_FORMATS = ['jpeg', 'png', 'heic'] as const;
export type AllowedFormat = (typeof ALLOWED_FORMATS)[number];

export const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'heic', 'heif'] as const;

/** MIME types browsers may report for the allowed formats. HEIC is often reported as "". */
export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
] as const;

export const FORMAT_MIME: Record<AllowedFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
};

export const FORMAT_EXTENSION: Record<AllowedFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  heic: 'heic',
};

/**
 * Default thresholds. The API exposes the effective values on GET /api/config so the
 * web app always shows the numbers the server actually enforces.
 */
export const DEFAULT_VALIDATION_RULES = {
  maxUploadBytes: 20 * 1024 * 1024,
  maxImagesPerBatch: 10,
  minFileBytes: 10 * 1024,
  minImageSide: 512,
  /** Laplacian variance of the face crop at 256px; sharp faces ≈ 50–250, blurred < 30. */
  blurThreshold: 35,
  faceMinConfidence: 0.5,
  minFaceRatio: 0.12,
  minFacePixels: 120,
  phashMaxDistance: 10,
} as const;

export type ValidationRules = { -readonly [K in keyof typeof DEFAULT_VALIDATION_RULES]: number };

/** Human-readable checklist shown in the "Photo requirements" panel. */
export function describeRules(rules: ValidationRules): string[] {
  return [
    'JPG, PNG or HEIC format',
    `At least ${rules.minImageSide}×${rules.minImageSide} pixels and ${Math.round(rules.minFileBytes / 1024)} KB`,
    `Under ${Math.round(rules.maxUploadBytes / (1024 * 1024))} MB per file`,
    'Sharp, in-focus face',
    'Exactly one face, reasonably close to the camera',
    'Each photo clearly different from the others',
  ];
}
