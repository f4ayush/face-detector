import heicConvert from 'heic-convert';
import sharp from 'sharp';
import type { AllowedFormat } from '@photo-validator/shared';

/** Guard against decompression bombs: refuse anything above 50 megapixels. */
const MAX_INPUT_PIXELS = 50_000_000;
const THUMB_SIZE = 400;
/** Analysis runs on a downscaled copy; detectors don't need more than this. */
export const ANALYSIS_MAX_SIDE = 640;

export interface DecodedImage {
  /** Normalised full-size JPEG: EXIF orientation applied, metadata stripped. */
  processed: Buffer;
  /** 400px JPEG for grid previews. */
  thumbnail: Buffer;
  width: number;
  height: number;
  /** Downscaled RGB pixels for analysis (blur, faces). */
  analysis: RawImage;
}

export interface RawImage {
  data: Buffer;
  width: number;
  height: number;
  channels: 1 | 3;
}

function safeSharp(input: Buffer) {
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
}

/**
 * HEIC → JPEG. sharp's prebuilt libvips ships without an HEVC decoder (patent licensing), so
 * decoding goes through heic-convert (libheif compiled to JS/WASM).
 */
export async function heicToJpeg(buffer: Buffer): Promise<Buffer> {
  const out = await heicConvert({ buffer, format: 'JPEG', quality: 0.92 });
  return Buffer.from(out);
}

export async function decodeImage(buffer: Buffer, format: AllowedFormat): Promise<DecodedImage> {
  const source = format === 'heic' ? await heicToJpeg(buffer) : buffer;

  // Apply EXIF orientation once and flatten any alpha; this is the canonical pixel data.
  const processed = await safeSharp(source)
    .rotate()
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();

  const [meta, thumbnail, analysisRaw] = await Promise.all([
    safeSharp(processed).metadata(),
    safeSharp(processed)
      .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer(),
    safeSharp(processed)
      .resize({
        width: ANALYSIS_MAX_SIDE,
        height: ANALYSIS_MAX_SIDE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
  ]);

  if (!meta.width || !meta.height) throw new Error('Could not read image dimensions');

  return {
    processed,
    thumbnail,
    width: meta.width,
    height: meta.height,
    analysis: {
      data: analysisRaw.data,
      width: analysisRaw.info.width,
      height: analysisRaw.info.height,
      channels: 3,
    },
  };
}

/**
 * Grayscale raw pixels of a region (or the whole image), resized so the longest side is
 * exactly `side`. Fixing the size makes the Laplacian variance comparable across photos of
 * different resolutions and face sizes.
 */
export async function grayscaleRegion(
  processed: Buffer,
  region: { left: number; top: number; width: number; height: number } | null,
  side: number,
): Promise<RawImage> {
  let pipeline = safeSharp(processed);
  if (region) pipeline = pipeline.extract(region);
  const { data, info } = await pipeline
    .resize({ width: side, height: side, fit: 'inside' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: 1 };
}
