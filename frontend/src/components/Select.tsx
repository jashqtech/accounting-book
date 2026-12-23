import { SelectHTMLAttributes } from 'react';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  compact?: boolean;
}

export function Select({
  className = '',
  compact = false,
  children,
  ...props
}: SelectProps) {
  return (
    <div className="relative">
      <select
        {...props}
        className={`w-full cursor-pointer appearance-none rounded-lg border border-neutral-300 bg-white text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 ${
          compact
            ? 'py-2 pl-2.5 pr-6 text-[13px]'
            : 'py-2 pl-3 pr-9 text-sm'
        } ${className}`}
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-neutral-500 ${
          compact ? 'right-1.5 h-3.5 w-3.5' : 'right-2.5 h-4 w-4'
        }`}
      >
        <path
          fillRule="evenodd"
          d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
          clipRule="evenodd"
        />
      </svg>
    </div>
  );
}
