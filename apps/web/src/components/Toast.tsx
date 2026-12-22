import { useEffect } from 'react';

export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 6000);
    return () => clearTimeout(t);
  }, [message, onClose]);

  if (!message) return null;
  return (
    <div
      role="alert"
      className="fixed bottom-6 left-1/2 z-50 flex max-w-md -translate-x-1/2 items-start gap-3 rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white shadow-2xl"
    >
      <span
        className="mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full bg-reject-500"
        aria-hidden
      />
      <p className="flex-1">{message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss"
        className="text-neutral-400 hover:text-white"
      >
        ×
      </button>
    </div>
  );
}
