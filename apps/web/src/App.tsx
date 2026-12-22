import { Dropzone } from './components/Dropzone';
import { PhotoCard } from './components/PhotoCard';
import { ProgressHeader } from './components/ProgressHeader';
import { Requirements } from './components/Requirements';
import { Section } from './components/Section';
import { Toast } from './components/Toast';
import { usePhotoBatch } from './hooks/usePhotoBatch';

export default function App() {
  const batch = usePhotoBatch();
  const { accepted, processing, rejected } = batch.buckets;
  const slotsLeft = Math.max(0, batch.rules.maxImagesPerBatch - batch.slotsUsed);
  const minPhotos = Math.min(6, batch.rules.maxImagesPerBatch);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-500 text-white"
              aria-hidden
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21a8 8 0 0 1 16 0" />
              </svg>
            </span>
            <span className="text-base font-semibold">Photo Validator</span>
          </div>
          <button
            type="button"
            onClick={batch.startNewSet}
            className="text-xs font-medium text-neutral-500 hover:text-neutral-900"
            title="Start a fresh photo set"
          >
            New set
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-8 px-4 py-8 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Upload photos</h1>
            <p className="mt-2 text-sm text-neutral-600">
              Select at least <strong>{minPhotos}</strong> of your best photos. A mix of close-ups,
              selfies and mid-range shots helps most. Each photo is checked for format, resolution,
              sharpness, a single clearly visible face, and duplicates.
            </p>
          </div>
          <Dropzone
            disabled={batch.loading || slotsLeft === 0}
            slotsLeft={slotsLeft}
            maxMb={Math.round(batch.rules.maxUploadBytes / (1024 * 1024))}
            onFiles={(files) => void batch.addFiles(files)}
          />
          <p className="text-xs text-neutral-400">
            Files are checked in your browser first, then analysed on the server. Nothing leaves
            your set.
          </p>
        </aside>

        <div className="space-y-6">
          <ProgressHeader
            accepted={accepted.length}
            target={batch.rules.maxImagesPerBatch}
            processing={processing.length}
            rejected={rejected.length}
            realtime={batch.realtime}
          />

          {batch.loading && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="shimmer aspect-square rounded-xl" />
              ))}
            </div>
          )}

          {processing.length > 0 && (
            <Section
              title="Hang tight – we're checking your photos"
              subtitle="We're verifying the quality of your uploads to make sure you get the best results."
              tone="processing"
            >
              <Grid>
                {processing.map((item) => (
                  <PhotoCard key={item.clientId} item={item} onRemove={batch.removeItem} />
                ))}
              </Grid>
            </Section>
          )}

          {!batch.loading && (
            <Section
              title="Accepted photos"
              subtitle={
                accepted.length === 0
                  ? 'Photos that pass every check will appear here.'
                  : accepted.length >= minPhotos
                    ? `Great – you have ${accepted.length} good photos. You can move to the next step.`
                    : `${minPhotos - accepted.length} more good photo${minPhotos - accepted.length === 1 ? '' : 's'} needed.`
              }
              tone="accept"
              badge={<CountBadge n={accepted.length} tone="accept" />}
            >
              {accepted.length === 0 ? (
                <EmptyState />
              ) : (
                <Grid>
                  {accepted.map((item) => (
                    <PhotoCard key={item.clientId} item={item} onRemove={batch.removeItem} />
                  ))}
                </Grid>
              )}
            </Section>
          )}

          {rejected.length > 0 && (
            <Section
              title="Some photos didn't meet our guidelines"
              subtitle={
                accepted.length >= minPhotos
                  ? `You can move to the next step as you've uploaded ${accepted.length} good photos. Replacing these is optional.`
                  : 'Hover a reason to see what to fix, then upload a replacement.'
              }
              tone="reject"
              collapsible
              badge={<CountBadge n={rejected.length} tone="reject" />}
            >
              <Grid>
                {rejected.map((item) => (
                  <PhotoCard
                    key={item.clientId}
                    item={item}
                    onRemove={batch.removeItem}
                    onRetry={batch.retryItem}
                  />
                ))}
              </Grid>
            </Section>
          )}

          <Requirements rules={batch.rules} />
        </div>
      </main>

      <div className="sr-only-live" aria-live="polite">
        {processing.length > 0
          ? `${processing.length} photo${processing.length === 1 ? '' : 's'} being checked`
          : `${accepted.length} accepted, ${rejected.length} rejected`}
      </div>
      <Toast message={batch.error} onClose={batch.clearError} />
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">{children}</div>;
}

function CountBadge({ n, tone }: { n: number; tone: 'accept' | 'reject' }) {
  return (
    <span
      className={[
        'rounded-full px-2 py-0.5 text-xs font-semibold',
        tone === 'accept' ? 'bg-accept-500/15 text-accept-600' : 'bg-reject-500/15 text-reject-600',
      ].join(' ')}
    >
      {n}
    </span>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 py-10 text-center">
      <svg
        width="36"
        height="36"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-neutral-300"
        aria-hidden
      >
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <circle cx="9" cy="10" r="2" />
        <path d="m21 16-5-5-8 8" />
      </svg>
      <p className="mt-3 text-sm text-neutral-500">No accepted photos yet</p>
    </div>
  );
}
