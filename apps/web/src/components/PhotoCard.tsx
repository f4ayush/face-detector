import { useState } from 'react';
import { REJECTION_COPY } from '@photo-validator/shared';
import type { UploadItem } from '../hooks/batchReducer';
import { bucketOf } from '../hooks/batchReducer';
import { formatBytes } from '../lib/format';

interface Props {
  item: UploadItem;
  onRemove: (item: UploadItem) => void;
  onRetry?: (item: UploadItem) => void;
}

/** Status pill under a processing tile. */
function processingLabel(item: UploadItem): string {
  switch (item.phase) {
    case 'validating':
      return 'Checking file…';
    case 'uploading':
      return `Uploading ${Math.round(item.progress * 100)}%`;
    case 'server':
      return item.image?.status === 'PROCESSING' ? 'Analysing…' : 'Queued…';
    default:
      return '';
  }
}

/** What went wrong, for a rejected tile. */
function rejection(item: UploadItem): { label: string; hint: string; retryable: boolean } {
  if (item.phase === 'client_rejected') {
    if (item.clientReason === 'TOO_LARGE') {
      return { label: 'File too large', hint: item.clientMessage ?? '', retryable: false };
    }
    const copy = REJECTION_COPY[item.clientReason ?? 'INVALID_FORMAT'];
    return { label: copy.label, hint: item.clientMessage ?? copy.hint, retryable: false };
  }
  if (item.phase === 'upload_failed') {
    return {
      label: 'Upload failed',
      hint: item.clientMessage ?? 'Please try again.',
      retryable: true,
    };
  }
  const img = item.image;
  if (img?.status === 'FAILED') {
    return {
      label: 'Could not process',
      hint: img.errorMessage ?? 'Something went wrong. Try again.',
      retryable: true,
    };
  }
  if (img?.rejectionReason) {
    const copy = REJECTION_COPY[img.rejectionReason];
    return {
      label: copy.label,
      hint: img.rejectionDetail ?? copy.hint,
      // Re-check makes sense only for similarity (after deleting the twin); others need a new photo.
      retryable: img.rejectionReason === 'TOO_SIMILAR' && !!img.thumbnailUrl,
    };
  }
  return { label: 'Rejected', hint: '', retryable: false };
}

export function PhotoCard({ item, onRemove, onRetry }: Props) {
  const bucket = bucketOf(item);
  const [showHint, setShowHint] = useState(false);
  const [imgError, setImgError] = useState(false);

  const src = item.image?.thumbnailUrl ?? item.localPreviewUrl;
  const isRejected = bucket === 'rejected';
  const isProcessing = bucket === 'processing';
  const rej = isRejected ? rejection(item) : null;

  return (
    <figure className="group relative">
      <div
        className={[
          'relative aspect-square overflow-hidden rounded-xl bg-neutral-200',
          isRejected ? 'ring-1 ring-reject-500/40' : '',
        ].join(' ')}
      >
        {src && !imgError ? (
          <img
            src={src}
            alt={item.fileName}
            loading="lazy"
            onError={() => setImgError(true)}
            className={[
              'h-full w-full object-cover transition-all duration-300',
              isProcessing ? 'scale-105 blur-sm' : '',
              isRejected ? 'saturate-50' : '',
            ].join(' ')}
          />
        ) : (
          <div
            className={[
              'flex h-full w-full items-center justify-center',
              isProcessing ? 'shimmer' : '',
            ].join(' ')}
          >
            <span className="px-2 text-center text-xs text-neutral-500">
              {item.format === 'heic' && isProcessing
                ? 'Converting HEIC…'
                : isRejected
                  ? 'No preview'
                  : ''}
            </span>
          </div>
        )}

        {/* face box overlay on accepted photos */}
        {bucket === 'accepted' && item.image?.faceBox && item.image.width && item.image.height && (
          <FaceOutline image={item.image} />
        )}

        {isProcessing && (
          <div className="absolute inset-x-0 bottom-0 bg-black/50 px-2 py-1 text-center text-[11px] font-medium text-white">
            {processingLabel(item)}
          </div>
        )}
        {item.phase === 'uploading' && (
          <div className="absolute inset-x-0 top-0 h-1 bg-black/20">
            <div
              className="h-full bg-brand-500 transition-[width]"
              style={{ width: `${Math.round(item.progress * 100)}%` }}
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => onRemove(item)}
          aria-label={`Remove ${item.fileName}`}
          className="absolute top-2 right-2 rounded-full bg-white/90 p-1.5 text-neutral-700 shadow transition hover:bg-white hover:text-reject-600 focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <TrashIcon />
        </button>
      </div>

      <figcaption className="mt-1.5 text-center">
        {rej ? (
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowHint((s) => !s)}
              onMouseEnter={() => setShowHint(true)}
              onMouseLeave={() => setShowHint(false)}
              aria-expanded={showHint}
              className="text-xs font-medium text-reject-600 underline decoration-dotted underline-offset-2"
            >
              {rej.label}
            </button>
            {rej.retryable && onRetry && (
              <button
                type="button"
                onClick={() => onRetry(item)}
                className="ml-2 text-xs font-medium text-brand-600 hover:underline"
              >
                Try again
              </button>
            )}
            {showHint && rej.hint && (
              <div
                role="tooltip"
                className="absolute bottom-full left-1/2 z-10 mb-2 w-56 -translate-x-1/2 rounded-lg bg-neutral-900 p-3 text-left text-xs text-neutral-100 shadow-xl"
              >
                <p className="mb-1 flex items-center gap-1 font-semibold text-white">
                  <span className="inline-block h-2 w-2 rounded-full bg-reject-500" /> {rej.label}
                </p>
                <p className="leading-snug text-neutral-300">{rej.hint}</p>
              </div>
            )}
          </div>
        ) : (
          <p
            className="truncate text-xs text-neutral-500"
            title={`${item.fileName} · ${formatBytes(item.fileSize)}`}
          >
            {item.image?.width && item.image.height
              ? `${item.image.width}×${item.image.height}`
              : formatBytes(item.fileSize)}
          </p>
        )}
      </figcaption>
    </figure>
  );
}

function FaceOutline({ image }: { image: NonNullable<UploadItem['image']> }) {
  const box = image.faceBox!;
  const w = image.width!;
  const h = image.height!;
  // Thumbnail is object-cover'd into a square: compute the visible crop of the source.
  const side = Math.min(w, h);
  const offX = (w - side) / 2;
  const offY = (h - side) / 2;
  const left = ((box.x - offX) / side) * 100;
  const top = ((box.y - offY) / side) * 100;
  const width = (box.width / side) * 100;
  const height = (box.height / side) * 100;
  if (left < -5 || top < -5 || left + width > 105 || top + height > 105) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute rounded-md border-2 border-accept-500/80 opacity-0 transition-opacity group-hover:opacity-100"
      style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
    />
  );
}

function TrashIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6h12z" />
    </svg>
  );
}
