import { useEffect, useRef } from 'react';
import type { BatchEvent } from '@photo-validator/shared';
import { api } from '../api/client';

interface Options {
  batchId: string | null;
  onEvent: (event: BatchEvent) => void;
  /** Called when SSE gives up so the caller can switch to polling. */
  onFallback: () => void;
}

const MAX_CONSECUTIVE_ERRORS = 2;

/** Subscribe to the batch's server-sent events; fall back after repeated failures. */
export function useBatchEvents({ batchId, onEvent, onFallback }: Options): void {
  // Keep the latest callbacks without re-subscribing the EventSource on every render.
  const onEventRef = useRef(onEvent);
  const onFallbackRef = useRef(onFallback);
  useEffect(() => {
    onEventRef.current = onEvent;
    onFallbackRef.current = onFallback;
  });

  useEffect(() => {
    if (!batchId || typeof EventSource === 'undefined') {
      if (batchId) onFallbackRef.current();
      return;
    }
    let errors = 0;
    const source = new EventSource(api.eventsUrl(batchId));

    const handle = (e: MessageEvent<string>) => {
      errors = 0;
      try {
        onEventRef.current(JSON.parse(e.data) as BatchEvent);
      } catch {
        /* ignore malformed frames */
      }
    };
    source.addEventListener('image_updated', handle as EventListener);
    source.addEventListener('image_deleted', handle as EventListener);
    source.onopen = () => {
      errors = 0;
    };
    source.onerror = () => {
      errors += 1;
      if (errors >= MAX_CONSECUTIVE_ERRORS) {
        source.close();
        onFallbackRef.current();
      }
    };
    return () => source.close();
  }, [batchId]);
}
