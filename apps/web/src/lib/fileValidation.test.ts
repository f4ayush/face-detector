import { describe, expect, it } from 'vitest';
import { extensionOf, sniffFormat, validateFile } from './fileValidation';

const JPEG_HEAD = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG_HEAD = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const HEIC_HEAD = new Uint8Array([
  0,
  0,
  0,
  0x18,
  ...'ftyp'.split('').map((c) => c.charCodeAt(0)),
  ...'heic'.split('').map((c) => c.charCodeAt(0)),
  0,
  0,
  0,
  0,
  ...'mif1heic'.split('').map((c) => c.charCodeAt(0)),
]);
const GIF_HEAD = new Uint8Array('GIF89a'.split('').map((c) => c.charCodeAt(0)));

function file(bytes: Uint8Array, name: string, type: string, size = bytes.length): File {
  const padded = new Uint8Array(Math.max(size, bytes.length));
  padded.set(bytes);
  return new File([padded], name, { type });
}

describe('sniffFormat', () => {
  it('detects jpeg, png and heic from magic bytes', () => {
    expect(sniffFormat(JPEG_HEAD)).toBe('jpeg');
    expect(sniffFormat(PNG_HEAD)).toBe('png');
    expect(sniffFormat(HEIC_HEAD)).toBe('heic');
  });
  it('returns null for other content', () => {
    expect(sniffFormat(GIF_HEAD)).toBeNull();
    expect(sniffFormat(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(sniffFormat(new Uint8Array(0))).toBeNull();
  });
});

describe('validateFile', () => {
  const MAX = 5 * 1024 * 1024;

  it('accepts a jpeg with a normal name and type', async () => {
    const r = await validateFile(file(JPEG_HEAD, 'me.jpg', 'image/jpeg'), MAX);
    expect(r).toEqual({ ok: true, format: 'jpeg', reason: null, message: null });
  });

  it('accepts a HEIC even when the browser reports no MIME type', async () => {
    const r = await validateFile(file(HEIC_HEAD, 'IMG_0001.HEIC', ''), MAX);
    expect(r.ok).toBe(true);
    expect(r.format).toBe('heic');
  });

  it('rejects a disallowed extension and type up front', async () => {
    const r = await validateFile(file(GIF_HEAD, 'anim.gif', 'image/gif'), MAX);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('INVALID_FORMAT');
  });

  it('rejects a renamed file whose bytes are not an image', async () => {
    const r = await validateFile(file(new Uint8Array([0x68, 0x69]), 'fake.jpg', 'image/jpeg'), MAX);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('INVALID_FORMAT');
    expect(r.message).toContain('fake.jpg');
  });

  it('rejects oversize files after confirming the format', async () => {
    const r = await validateFile(file(PNG_HEAD, 'big.png', 'image/png', MAX + 1), MAX);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('TOO_LARGE');
    expect(r.format).toBe('png');
  });
});

describe('extensionOf', () => {
  it('lowercases and handles missing extensions', () => {
    expect(extensionOf('Photo.JPG')).toBe('jpg');
    expect(extensionOf('archive.tar.gz')).toBe('gz');
    expect(extensionOf('noext')).toBe('');
  });
});
