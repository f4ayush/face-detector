import { useState, type ReactNode } from 'react';

interface Props {
  title: string;
  subtitle?: string;
  tone?: 'neutral' | 'accept' | 'reject' | 'processing';
  collapsible?: boolean;
  defaultOpen?: boolean;
  badge?: ReactNode;
  children: ReactNode;
}

const toneClass: Record<NonNullable<Props['tone']>, string> = {
  neutral: 'border-neutral-200 bg-white',
  accept: 'border-accept-500/20 bg-accept-50/40',
  reject: 'border-reject-500/20 bg-reject-50/40',
  processing: 'border-brand-500/20 bg-brand-50/40',
};

export function Section({
  title,
  subtitle,
  tone = 'neutral',
  collapsible = false,
  defaultOpen = true,
  badge,
  children,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={['rounded-2xl border p-5 shadow-sm', toneClass[tone]].join(' ')}>
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            {title}
            {badge}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>}
        </div>
        {collapsible && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className={['transition-transform', open ? 'rotate-180' : ''].join(' ')}
              aria-hidden
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
      </header>
      {open && <div className="mt-4">{children}</div>}
    </section>
  );
}
