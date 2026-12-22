/**
 * Browsers (other than Safari) can't render HEIC. For an immediate local preview we decode
 * it in the browser with heic2any, loaded lazily so the ~1 MB library only ships when a HEIC
 * file is actually picked. If it fails we simply wait for the server-side JPEG.
 */
export async function heicToPreviewUrl(file: File): Promise<string | null> {
  try {
    const { default: heic2any } = await import('heic2any');
    const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.7 });
    const blob = Array.isArray(out) ? out[0] : out;
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  }
}
