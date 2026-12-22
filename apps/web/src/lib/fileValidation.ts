import {
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  type AllowedFormat,
  type RejectionReason,
} from '@photo-validator/shared';

export interface ClientValidationResult {
  ok: boolean;
  format: AllowedFormat | null;
  reason: RejectionReason | 'TOO_LARGE' | null;
  message: string | null;
}

export function extensionOf(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

/**
 * Sniff the format from the first bytes, like the server does. Browsers frequently report
 * HEIC files with an empty MIME type, and extensions can be anything, so this is the check
 * that actually matters client-side.
 */
export function sniffFormat(bytes: Uint8Array): AllowedFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  )
    return 'png';
  // ISO BMFF: [size:4]['ftyp'][major brand:4][minor:4][compatible brands...]
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp') {
    const brands = new Set<string>();
    for (let off = 8; off + 4 <= Math.min(bytes.length, 64); off += 4)
      brands.add(ascii(bytes, off, off + 4));
    const heicBrands = [
      'heic',
      'heix',
      'hevc',
      'hevx',
      'heim',
      'heis',
      'hevm',
      'hevs',
      'mif1',
      'msf1',
    ];
    if (heicBrands.some((b) => brands.has(b))) return 'heic';
  }
  return null;
}

function ascii(bytes: Uint8Array, from: number, to: number): string {
  let s = '';
  for (let i = from; i < to; i++) s += String.fromCharCode(bytes[i] ?? 0);
  return s;
}

export async function readHead(file: File, length = 64): Promise<Uint8Array> {
  const buf = await file.slice(0, length).arrayBuffer();
  return new Uint8Array(buf);
}

/** Cheap pre-flight so obviously invalid files never leave the browser. */
export async function validateFile(file: File, maxBytes: number): Promise<ClientValidationResult> {
  const ext = extensionOf(file.name);
  const mimeOk =
    file.type === '' || (ALLOWED_MIME_TYPES as readonly string[]).includes(file.type.toLowerCase());
  const extOk = (ALLOWED_EXTENSIONS as readonly string[]).includes(ext);

  if (!mimeOk && !extOk) {
    return {
      ok: false,
      format: null,
      reason: 'INVALID_FORMAT',
      message: `"${file.name}" is not a JPG, PNG or HEIC file.`,
    };
  }

  const format = sniffFormat(await readHead(file));
  if (!format) {
    return {
      ok: false,
      format: null,
      reason: 'INVALID_FORMAT',
      message: `"${file.name}" does not contain JPG, PNG or HEIC image data.`,
    };
  }

  if (file.size > maxBytes) {
    return {
      ok: false,
      format,
      reason: 'TOO_LARGE',
      message: `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB; the limit is ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }

  return { ok: true, format, reason: null, message: null };
}
