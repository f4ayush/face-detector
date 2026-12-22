/** Lifecycle of an uploaded image on the server. */
export const IMAGE_STATUSES = ['UPLOADED', 'PROCESSING', 'ACCEPTED', 'REJECTED', 'FAILED'] as const;
export type ImageStatus = (typeof IMAGE_STATUSES)[number];

/** Statuses that mean the pipeline has finished with this image. */
export const TERMINAL_STATUSES: ReadonlySet<ImageStatus> = new Set([
  'ACCEPTED',
  'REJECTED',
  'FAILED',
]);

export function isTerminalStatus(status: ImageStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}
