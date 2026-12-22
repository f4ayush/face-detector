import type { AllowedFormat, ImageDto, RejectionReason } from '@photo-validator/shared';

/**
 * One tile in the UI. An item starts life as a local File and, once the API has accepted the
 * upload, carries the server's ImageDto. Items loaded from the server after a refresh have
 * no File. The `phase` tracks the client-side part of the lifecycle; the server-side part
 * lives in `image.status`.
 */
export type LocalPhase =
  | 'validating' // reading magic bytes
  | 'client_rejected' // never uploaded (bad format / too large)
  | 'uploading'
  | 'upload_failed' // network/HTTP error; can be retried by re-adding the file
  | 'server'; // the API has a row for it

export interface UploadItem {
  clientId: string;
  phase: LocalPhase;
  file?: File;
  fileName: string;
  fileSize: number;
  format: AllowedFormat | null;
  /** Object URL (or heic2any output) for an instant preview. */
  localPreviewUrl: string | null;
  progress: number; // 0..1 while uploading
  clientReason: RejectionReason | 'TOO_LARGE' | null;
  clientMessage: string | null;
  image: ImageDto | null;
  addedAt: number;
}

export interface BatchState {
  items: Record<string, UploadItem>;
  order: string[]; // clientIds in display order
  /** Transient, user-facing error (e.g. batch full). */
  error: string | null;
}

export const initialState: BatchState = { items: {}, order: [], error: null };

export type Action =
  | { type: 'files_added'; items: UploadItem[] }
  | { type: 'client_validated'; clientId: string; format: AllowedFormat }
  | {
      type: 'client_rejected';
      clientId: string;
      reason: RejectionReason | 'TOO_LARGE';
      message: string;
      format: AllowedFormat | null;
    }
  | { type: 'preview_ready'; clientId: string; url: string }
  | { type: 'upload_progress'; clientIds: string[]; progress: number }
  | { type: 'upload_done'; clientIds: string[]; images: ImageDto[] }
  | { type: 'upload_failed'; clientIds: string[]; message: string }
  | { type: 'server_images_loaded'; images: ImageDto[] }
  | { type: 'image_updated'; image: ImageDto }
  | { type: 'image_removed'; imageId: string }
  | { type: 'item_removed'; clientId: string }
  | { type: 'error'; message: string | null };

function patch(state: BatchState, clientId: string, changes: Partial<UploadItem>): BatchState {
  const current = state.items[clientId];
  if (!current) return state;
  return { ...state, items: { ...state.items, [clientId]: { ...current, ...changes } } };
}

export function findClientIdByImage(state: BatchState, imageId: string): string | undefined {
  return state.order.find((id) => state.items[id]?.image?.id === imageId);
}

export function batchReducer(state: BatchState, action: Action): BatchState {
  switch (action.type) {
    case 'files_added': {
      const items = { ...state.items };
      const order = [...state.order];
      for (const item of action.items) {
        items[item.clientId] = item;
        order.push(item.clientId);
      }
      return { ...state, items, order, error: null };
    }

    case 'client_validated':
      return patch(state, action.clientId, {
        phase: 'uploading',
        format: action.format,
        progress: 0,
      });

    case 'client_rejected':
      return patch(state, action.clientId, {
        phase: 'client_rejected',
        clientReason: action.reason,
        clientMessage: action.message,
        format: action.format,
      });

    case 'preview_ready':
      return patch(state, action.clientId, { localPreviewUrl: action.url });

    case 'upload_progress': {
      let next = state;
      for (const id of action.clientIds) next = patch(next, id, { progress: action.progress });
      return next;
    }

    case 'upload_done': {
      // The API returns one ImageDto per file, in the order the files were sent.
      let next = state;
      action.clientIds.forEach((clientId, i) => {
        const image = action.images[i];
        if (image) next = patch(next, clientId, { phase: 'server', image, progress: 1 });
      });
      return next;
    }

    case 'upload_failed': {
      let next = state;
      for (const id of action.clientIds) {
        next = patch(next, id, { phase: 'upload_failed', clientMessage: action.message });
      }
      return next;
    }

    case 'server_images_loaded': {
      // Merge: keep existing tiles (and their local previews), add unknown server rows.
      const items = { ...state.items };
      const order = [...state.order];
      const known = new Set(
        Object.values(items)
          .map((i) => i.image?.id)
          .filter(Boolean),
      );
      for (const image of action.images) {
        const existing = findClientIdByImage(state, image.id);
        if (existing) {
          items[existing] = { ...items[existing]!, image };
          continue;
        }
        if (known.has(image.id)) continue;
        const clientId = `srv-${image.id}`;
        items[clientId] = {
          clientId,
          phase: 'server',
          fileName: image.originalFilename,
          fileSize: image.originalSizeBytes,
          format: image.format,
          localPreviewUrl: null,
          progress: 1,
          clientReason: null,
          clientMessage: null,
          image,
          addedAt: Date.parse(image.createdAt),
        };
        order.push(clientId);
      }
      order.sort((a, b) => (items[a]?.addedAt ?? 0) - (items[b]?.addedAt ?? 0));
      return { ...state, items, order };
    }

    case 'image_updated': {
      const clientId = findClientIdByImage(state, action.image.id);
      if (!clientId) {
        // An image we don't know yet (e.g. uploaded from another tab): add it.
        return batchReducer(state, { type: 'server_images_loaded', images: [action.image] });
      }
      return patch(state, clientId, { image: action.image });
    }

    case 'image_removed': {
      const clientId = findClientIdByImage(state, action.imageId);
      return clientId ? batchReducer(state, { type: 'item_removed', clientId }) : state;
    }

    case 'item_removed': {
      if (!state.items[action.clientId]) return state;
      const items = { ...state.items };
      const removed = items[action.clientId];
      if (removed?.localPreviewUrl?.startsWith('blob:'))
        URL.revokeObjectURL(removed.localPreviewUrl);
      delete items[action.clientId];
      return { ...state, items, order: state.order.filter((id) => id !== action.clientId) };
    }

    case 'error':
      return { ...state, error: action.message };

    default:
      return state;
  }
}

/* ---------- derived views ---------- */

export type Bucket = 'processing' | 'accepted' | 'rejected';

export function bucketOf(item: UploadItem): Bucket {
  if (item.phase === 'client_rejected' || item.phase === 'upload_failed') return 'rejected';
  if (item.phase !== 'server' || !item.image) return 'processing';
  switch (item.image.status) {
    case 'ACCEPTED':
      return 'accepted';
    case 'REJECTED':
    case 'FAILED':
      return 'rejected';
    default:
      return 'processing';
  }
}

export function selectBuckets(state: BatchState): Record<Bucket, UploadItem[]> {
  const out: Record<Bucket, UploadItem[]> = { processing: [], accepted: [], rejected: [] };
  for (const id of state.order) {
    const item = state.items[id];
    if (item) out[bucketOf(item)].push(item);
  }
  return out;
}

/** Items that occupy a slot in the batch (everything the server knows + anything in flight). */
export function countSlotsUsed(state: BatchState): number {
  return state.order.filter((id) => {
    const item = state.items[id];
    return item && item.phase !== 'client_rejected' && item.phase !== 'upload_failed';
  }).length;
}
