/** Queue names and payload types. Keep every job contract here so API and worker agree. */
export const JOBS = {
  validateImage: 'image.validate',
  cleanupObjects: 'storage.cleanup',
} as const;

export interface ValidateImageJob {
  imageId: string;
}

export interface CleanupObjectsJob {
  keys: string[];
}
