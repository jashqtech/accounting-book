'use client';

interface LoaderProps {
  message?: string;
  compact?: boolean;
}

export function Loader({ message = 'Loading...', compact = false }: LoaderProps) {
  if (compact) {
    return (
      <div className="inline-flex items-center gap-2 text-xs text-neutral-500">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-800" />
        <span>{message}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-900" />
      <p className="text-sm font-medium text-neutral-600">{message}</p>
    </div>
  );
}
