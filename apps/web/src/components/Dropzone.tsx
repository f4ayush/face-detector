import { useCallback, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';

interface Props {
  disabled: boolean;
  slotsLeft: number;
  maxMb: number;
  onFiles: (files: File[]) => void;
}

const ACCEPT = '.jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif';

export function Dropzone({ disabled, slotsLeft, maxMb, onFiles }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const open = useCallback(() => {
    if (!disabled) inputRef.current?.click();
  }, [disabled]);

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      if (disabled) return;
      const files = Array.from(e.dataTransfer.files ?? []);
      if (files.length) onFiles(files);
    },
    [disabled, onFiles],
  );

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label="Upload photos"
      onClick={open}
      onKeyDown={onKey}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={[
        'rounded-xl border-2 border-dashed p-6 text-center transition-colors outline-none',
        disabled
          ? 'cursor-not-allowed border-neutral-200 bg-neutral-100 text-neutral-400'
          : dragging
            ? 'cursor-copy border-brand-500 bg-brand-50'
            : 'cursor-pointer border-neutral-300 bg-white hover:border-brand-500 hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500',
      ].join(' ')}
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      <span
        className={[
          'inline-block rounded-lg px-4 py-2 text-sm font-semibold text-white',
          disabled ? 'bg-neutral-300' : 'bg-brand-500',
        ].join(' ')}
      >
        {disabled ? 'Set is full' : 'Upload photos'}
      </span>
      <p className="mt-3 text-sm font-medium text-neutral-700">
        {disabled ? 'Remove a photo to add another' : 'Click to upload or drag and drop'}
      </p>
      <p className="mt-1 text-xs text-neutral-500">
        PNG, JPG, HEIC up to {maxMb} MB · {slotsLeft} slot{slotsLeft === 1 ? '' : 's'} left
      </p>
    </div>
  );
}
