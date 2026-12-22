import { fileTypeFromBuffer } from 'file-type';
import type { AllowedFormat } from '@photo-validator/shared';

/**
 * Decide the real format from the file's magic bytes. The client's MIME type and
 * extension are ignored: a renamed `.txt` or an SVG with a `.png` name is caught here.
 */
export async function sniffFormat(buffer: Buffer): Promise<AllowedFormat | null> {
  const type = await fileTypeFromBuffer(buffer);
  if (!type) return null;
  switch (type.mime) {
    case 'image/jpeg':
      return 'jpeg';
    case 'image/png':
      return 'png';
    case 'image/heic':
    case 'image/heif':
    case 'image/heic-sequence':
    case 'image/heif-sequence':
      return 'heic';
    default:
      return null;
  }
}
