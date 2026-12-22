/** Why an image was rejected. Order roughly matches the pipeline's check order. */
export const REJECTION_REASONS = [
  'INVALID_FORMAT',
  'TOO_SMALL',
  'LOW_RESOLUTION',
  'BLURRY',
  'NO_FACE',
  'FACE_TOO_SMALL',
  'MULTIPLE_FACES',
  'TOO_SIMILAR',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export interface RejectionCopy {
  /** Short label under the thumbnail, e.g. "Blurry face detected". */
  label: string;
  /** Tooltip / expanded explanation with the fix the user should apply. */
  hint: string;
}

export const REJECTION_COPY: Record<RejectionReason, RejectionCopy> = {
  INVALID_FORMAT: {
    label: 'Unsupported format',
    hint: 'Only JPG, PNG and HEIC images are accepted.',
  },
  TOO_SMALL: {
    label: 'File too small',
    hint: 'The file is too small to be a usable photo. Please upload the original, not a thumbnail.',
  },
  LOW_RESOLUTION: {
    label: 'Resolution too low',
    hint: 'Please upload a higher resolution photo. Avoid screenshots and heavily compressed images.',
  },
  BLURRY: {
    label: 'Blurry face detected',
    hint: 'We detected a blurry image. Please ensure the face is in focus.',
  },
  NO_FACE: {
    label: 'No face detected',
    hint: 'We could not find a face in this photo. Make sure your face is clearly visible.',
  },
  FACE_TOO_SMALL: {
    label: 'Face is too far away',
    hint: 'Your face is too small in the frame. Move closer to the camera or crop the photo.',
  },
  MULTIPLE_FACES: {
    label: 'Multiple faces detected',
    hint: 'Please upload photos where you are the only person in the frame.',
  },
  TOO_SIMILAR: {
    label: 'Too similar to another upload',
    hint: 'This photo is almost identical to one you already uploaded. Try a different pose or setting.',
  },
};
