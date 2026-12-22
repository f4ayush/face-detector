import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  DEFAULT_VALIDATION_RULES,
  isTerminalStatus,
  type BatchEvent,
  type ImageDto,
  type ValidationRules,
} from '@photo-validator/shared';
import { api, ApiError } from '../api/client';
import { heicToPreviewUrl } from '../lib/heicPreview';
import { validateFile } from '../lib/fileValidation';
import {
  batchReducer,
  countSlotsUsed,
  initialState,
  selectBuckets,
  type UploadItem,
} from './batchReducer';
import { useBatchEvents } from './useBatchEvents';

const STORAGE_KEY = 'photo-validator.batchId';
const FILES_PER_REQUEST = 3;
const PARALLEL_REQUESTS = 2;
const POLL_MS = 3000;
/** Even with SSE, reconcile occasionally while work is in flight (covers missed events). */
const SAFETY_POLL_MS = 10_000;

let clientSeq = 0;
const nextClientId = () => `local-${Date.now().toString(36)}-${(clientSeq++).toString(36)}`;

/**
 * Resolve (or create) the batch for this browser. Memoised at module level so concurrent
 * callers (e.g. React StrictMode's double-invoked effects in dev) share one request instead
 * of creating two batches.
 */
let batchIdPromise: Promise<string> | null = null;
function ensureBatchId(): Promise<string> {
  batchIdPromise ??= (async () => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        await api.getBatch(stored);
        return stored;
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
    }
    const created = await api.createBatch();
    localStorage.setItem(STORAGE_KEY, created.id);
    return created.id;
  })().catch((err) => {
    batchIdPromise = null; // allow a retry on the next mount
    throw err;
  });
  return batchIdPromise;
}

/**
 * The single source of truth for the upload screen: owns the batch id, the tile list, the
 * upload pipeline (validate → preview → chunked upload) and server synchronisation (SSE
 * with polling fallback).
 */
export function usePhotoBatch() {
  const [state, dispatch] = useReducer(batchReducer, initialState);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [rules, setRules] = useState<ValidationRules>({ ...DEFAULT_VALIDATION_RULES });
  const [loading, setLoading] = useState(true);
  const [usePolling, setUsePolling] = useState(false);
  // Latest state for async callbacks (addFiles reads slot counts after awaits).
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  /* ---------- bootstrap: config + batch + existing images ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await api.getConfig().catch(() => null);
        if (cfg && !cancelled) setRules(cfg.rules);

        const id = await ensureBatchId();
        if (cancelled) return;
        setBatchId(id);

        const images: ImageDto[] = [];
        let cursor: string | undefined;
        do {
          const page = await api.listImages(id, cursor);
          images.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        if (!cancelled) dispatch({ type: 'server_images_loaded', images });
      } catch (err) {
        if (!cancelled)
          dispatch({ type: 'error', message: errorMessage(err, 'Could not reach the server.') });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- realtime ---------- */
  const refreshImage = useCallback(async (imageId: string) => {
    try {
      const image = await api.getImage(imageId);
      dispatch({ type: 'image_updated', image });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404)
        dispatch({ type: 'image_removed', imageId });
    }
  }, []);

  const onEvent = useCallback(
    (event: BatchEvent) => {
      if (event.type === 'image_deleted')
        dispatch({ type: 'image_removed', imageId: event.imageId });
      else void refreshImage(event.imageId);
    },
    [refreshImage],
  );

  useBatchEvents({ batchId, onEvent, onFallback: () => setUsePolling(true) });

  const hasInFlight = useMemo(
    () =>
      state.order.some((id) => {
        const item = state.items[id];
        return item?.phase === 'server' && item.image && !isTerminalStatus(item.image.status);
      }),
    [state],
  );

  useEffect(() => {
    if (!batchId || !hasInFlight) return;
    const interval = usePolling ? POLL_MS : SAFETY_POLL_MS;
    const timer = setInterval(async () => {
      try {
        const page = await api.listImages(batchId);
        dispatch({ type: 'server_images_loaded', images: page.items });
      } catch {
        /* transient; try again next tick */
      }
    }, interval);
    return () => clearInterval(timer);
  }, [batchId, hasInFlight, usePolling]);

  /* ---------- upload pipeline ---------- */
  const addFiles = useCallback(
    async (files: File[]) => {
      if (!batchId || files.length === 0) return;

      const slotsLeft = rules.maxImagesPerBatch - countSlotsUsed(stateRef.current);
      if (slotsLeft <= 0) {
        dispatch({
          type: 'error',
          message: `You've reached the ${rules.maxImagesPerBatch}-photo limit for this set.`,
        });
        return;
      }
      const accepted = files.slice(0, slotsLeft);
      if (accepted.length < files.length) {
        dispatch({
          type: 'error',
          message: `Only ${slotsLeft} more photo${slotsLeft === 1 ? '' : 's'} fit in this set; the rest were skipped.`,
        });
      }

      const items: UploadItem[] = accepted.map((file) => ({
        clientId: nextClientId(),
        phase: 'validating',
        file,
        fileName: file.name,
        fileSize: file.size,
        format: null,
        localPreviewUrl: null,
        progress: 0,
        clientReason: null,
        clientMessage: null,
        image: null,
        addedAt: Date.now(),
      }));
      dispatch({ type: 'files_added', items });

      // 1. client-side validation (magic bytes, size)
      const uploadable: UploadItem[] = [];
      await Promise.all(
        items.map(async (item) => {
          const result = await validateFile(item.file!, rules.maxUploadBytes);
          if (!result.ok) {
            dispatch({
              type: 'client_rejected',
              clientId: item.clientId,
              reason: result.reason!,
              message: result.message!,
              format: result.format,
            });
          } else {
            dispatch({ type: 'client_validated', clientId: item.clientId, format: result.format! });
            uploadable.push({ ...item, format: result.format });
          }
          // 2. local preview (HEIC decoded lazily in the browser; may be null until server converts)
          if (result.format === 'heic') {
            void heicToPreviewUrl(item.file!).then((url) => {
              if (url) dispatch({ type: 'preview_ready', clientId: item.clientId, url });
            });
          } else if (result.format) {
            dispatch({
              type: 'preview_ready',
              clientId: item.clientId,
              url: URL.createObjectURL(item.file!),
            });
          }
        }),
      );

      // 3. upload in small chunks so one bad request doesn't take the whole set down
      const chunks: UploadItem[][] = [];
      for (let i = 0; i < uploadable.length; i += FILES_PER_REQUEST) {
        chunks.push(uploadable.slice(i, i + FILES_PER_REQUEST));
      }
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < chunks.length) {
          const chunk = chunks[cursor++]!;
          const ids = chunk.map((c) => c.clientId);
          try {
            const res = await api.uploadFiles(
              batchId,
              chunk.map((c) => c.file!),
              (p) => dispatch({ type: 'upload_progress', clientIds: ids, progress: p }),
            );
            dispatch({ type: 'upload_done', clientIds: ids, images: res.images });
          } catch (err) {
            dispatch({
              type: 'upload_failed',
              clientIds: ids,
              message: errorMessage(err, 'Upload failed'),
            });
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(PARALLEL_REQUESTS, chunks.length) }, runWorker),
      );
    },
    [batchId, rules.maxImagesPerBatch, rules.maxUploadBytes],
  );

  /* ---------- item actions ---------- */
  const removeItem = useCallback(async (item: UploadItem) => {
    dispatch({ type: 'item_removed', clientId: item.clientId });
    if (item.image) {
      try {
        await api.deleteImage(item.image.id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) {
          dispatch({ type: 'error', message: errorMessage(err, 'Could not delete the photo.') });
        }
      }
    }
  }, []);

  const retryItem = useCallback(
    async (item: UploadItem) => {
      if (item.image) {
        try {
          const image = await api.retryImage(item.image.id);
          dispatch({ type: 'image_updated', image });
        } catch (err) {
          dispatch({ type: 'error', message: errorMessage(err, 'Could not retry the photo.') });
        }
      } else if (item.file) {
        dispatch({ type: 'item_removed', clientId: item.clientId });
        await addFiles([item.file]);
      }
    },
    [addFiles],
  );

  const clearError = useCallback(() => dispatch({ type: 'error', message: null }), []);

  const startNewSet = useCallback(async () => {
    const batch = await api.createBatch();
    localStorage.setItem(STORAGE_KEY, batch.id);
    window.location.reload();
  }, []);

  const buckets = useMemo(() => selectBuckets(state), [state]);

  return {
    batchId,
    loading,
    rules,
    error: state.error,
    buckets,
    slotsUsed: countSlotsUsed(state),
    realtime: usePolling ? ('polling' as const) : ('live' as const),
    addFiles,
    removeItem,
    retryItem,
    clearError,
    startNewSet,
  };
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}
