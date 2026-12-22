interface Props {
  accepted: number;
  target: number;
  processing: number;
  rejected: number;
  realtime: 'live' | 'polling';
}

export function ProgressHeader({ accepted, target, processing, rejected, realtime }: Props) {
  const pct = Math.min(100, Math.round((accepted / target) * 100));
  return (
    <div>
      <div className="flex items-end justify-between">
        <h2 className="text-sm font-semibold text-neutral-900">Uploaded Images</h2>
        <p className="text-sm text-neutral-600" aria-live="polite">
          <span className="font-semibold text-neutral-900">{accepted}</span> of {target}
        </p>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={accepted}
        aria-label="Accepted photos"
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-neutral-200"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-reject-500 via-brand-500 to-accept-500 transition-[width] duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-2 flex items-center gap-4 text-xs text-neutral-500">
        {processing > 0 && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-brand-500" />
            {processing} checking
          </span>
        )}
        {rejected > 0 && <span>{rejected} rejected</span>}
        <span
          className="ml-auto flex items-center gap-1"
          title={realtime === 'live' ? 'Live updates' : 'Polling for updates'}
        >
          <span
            className={[
              'inline-block h-2 w-2 rounded-full',
              realtime === 'live' ? 'bg-accept-500' : 'bg-neutral-400',
            ].join(' ')}
          />
          {realtime === 'live' ? 'Live' : 'Polling'}
        </span>
      </div>
    </div>
  );
}
