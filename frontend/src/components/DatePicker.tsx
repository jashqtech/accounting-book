'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  minDate?: string;
  maxDate?: string;
  placeholder?: string;
  required?: boolean;
  compact?: boolean;
  className?: string;
  id?: string;
}

interface DateRangePickerProps {
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  onChange: (range: { fromDate: string; toDate: string }) => void;
  placeholder?: string;
  className?: string;
  id?: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toIsoDate(year: number, month: number, day: number): string {
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function formatDisplay(iso: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function buildMonthCells(viewYear: number, viewMonth: number): Array<number | null> {
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  return cells;
}

export function DatePicker({
  value,
  onChange,
  minDate,
  maxDate,
  placeholder = 'Select date',
  required = false,
  compact = false,
  className = '',
  id,
}: DatePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const initialDate = useMemo(() => {
    if (value) {
      const parsed = new Date(`${value}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date(2026, 0, 1);
  }, [value]);

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const days = useMemo(
    () => buildMonthCells(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const todayIso = open ? new Date().toISOString().slice(0, 10) : '';

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        onClick={() => {
          if (!open) {
            const parsed = value ? new Date(`${value}T00:00:00`) : new Date();
            if (!Number.isNaN(parsed.getTime())) {
              setViewYear(parsed.getFullYear());
              setViewMonth(parsed.getMonth());
            }
          }
          setOpen((prev) => !prev);
        }}
        className={`flex w-full cursor-pointer items-center justify-between rounded-lg border border-neutral-300 bg-white text-left text-neutral-900 transition hover:border-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 ${
          compact ? 'gap-1 px-2.5 py-2 text-[13px]' : 'px-3 py-2 text-sm'
        }`}
      >
        <span className={`truncate ${value ? 'text-neutral-900' : 'text-neutral-400'}`}>
          {value ? formatDisplay(value) : placeholder}
        </span>
        <svg
          className={`shrink-0 text-neutral-500 ${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      </button>

      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 h-0 w-0 opacity-0"
        />
      )}

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-68 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="cursor-pointer rounded-md p-1 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label="Previous month"
            >
              ‹
            </button>
            <span className="text-sm font-semibold text-neutral-900">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="cursor-pointer rounded-md p-1 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label="Next month"
            >
              ›
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((day) => (
              <span
                key={day}
                className="py-1 text-[11px] font-medium text-neutral-400"
              >
                {day}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {days.map((day, idx) => {
              if (day === null) {
                return <span key={`empty-${idx}`} />;
              }
              const iso = toIsoDate(viewYear, viewMonth, day);
              const isSelected = iso === value;
              const isToday = iso === todayIso;
              const isDisabled =
                Boolean(minDate && iso < minDate) ||
                Boolean(maxDate && iso > maxDate);
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium transition ${
                    isDisabled
                      ? 'cursor-not-allowed text-neutral-300'
                      : isSelected
                        ? 'cursor-pointer bg-neutral-900 text-white'
                        : isToday
                          ? 'cursor-pointer bg-neutral-100 font-semibold text-neutral-900 hover:bg-neutral-200'
                          : 'cursor-pointer text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-100 pt-2">
            {(() => {
              const todayDisabled =
                Boolean(minDate && todayIso < minDate) ||
                Boolean(maxDate && todayIso > maxDate);
              return (
                <button
                  type="button"
                  disabled={todayDisabled}
                  onClick={() => {
                    if (todayDisabled) return;
                    onChange(todayIso);
                    setOpen(false);
                  }}
                  className={`text-xs font-medium ${
                    todayDisabled
                      ? 'cursor-not-allowed text-neutral-300'
                      : 'cursor-pointer text-neutral-700 hover:text-neutral-900'
                  }`}
                >
                  Today
                </button>
              );
            })()}
            {!required && value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="cursor-pointer text-xs font-medium text-neutral-500 hover:text-neutral-800"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Single calendar supporting both 1-click single-day selection and 2-click range selection.
 */
export function DateRangePicker({
  fromDate,
  toDate,
  onChange,
  placeholder = 'All dates',
  className = '',
  id,
}: DateRangePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [anchorDate, setAnchorDate] = useState<string | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const initialDate = useMemo(() => {
    const refIso = fromDate || toDate;
    if (refIso) {
      const parsed = new Date(`${refIso}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  }, [fromDate, toDate]);

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setAnchorDate(null);
        setHoverDate(null);
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const days = useMemo(
    () => buildMonthCells(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const todayIso = open ? new Date().toISOString().slice(0, 10) : '';

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDayClick = (iso: string) => {
    if (!anchorDate) {
      // First click: immediately filter to this single date and allow optional 2nd click for range
      setAnchorDate(iso);
      onChange({ fromDate: iso, toDate: iso });
      return;
    }

    if (iso === anchorDate) {
      // Clicking the same date confirms single-date view and closes popover
      setAnchorDate(null);
      setHoverDate(null);
      setOpen(false);
      return;
    }

    const start = iso < anchorDate ? iso : anchorDate;
    const end = iso < anchorDate ? anchorDate : iso;
    setAnchorDate(null);
    setHoverDate(null);
    onChange({ fromDate: start, toDate: end });
    setOpen(false);
  };

  const displayLabel = useMemo(() => {
    if (!fromDate && !toDate) return placeholder;
    if (fromDate && toDate && fromDate !== toDate) {
      return `${formatDisplay(fromDate)} – ${formatDisplay(toDate)}`;
    }
    return formatDisplay(fromDate || toDate);
  }, [fromDate, toDate, placeholder]);

  const previewStart =
    anchorDate && hoverDate
      ? hoverDate < anchorDate
        ? hoverDate
        : anchorDate
      : fromDate;
  const previewEnd =
    anchorDate && hoverDate
      ? hoverDate < anchorDate
        ? anchorDate
        : hoverDate
      : toDate || fromDate;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        onClick={() => {
          if (!open) {
            const refIso = fromDate || toDate;
            const parsed = refIso ? new Date(`${refIso}T00:00:00`) : new Date();
            if (!Number.isNaN(parsed.getTime())) {
              setViewYear(parsed.getFullYear());
              setViewMonth(parsed.getMonth());
            }
            setAnchorDate(null);
            setHoverDate(null);
          }
          setOpen((prev) => !prev);
        }}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-left text-sm text-neutral-900 transition hover:border-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
      >
        <span
          className={`truncate ${
            fromDate || toDate ? 'text-neutral-900' : 'text-neutral-400'
          }`}
        >
          {displayLabel}
        </span>
        <svg
          className="h-4 w-4 shrink-0 text-neutral-500"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-72 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="cursor-pointer rounded-md p-1 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label="Previous month"
            >
              ‹
            </button>
            <span className="text-sm font-semibold text-neutral-900">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="cursor-pointer rounded-md p-1 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label="Next month"
            >
              ›
            </button>
          </div>

          <p className="mb-2 text-center text-[11px] text-neutral-500">
            {anchorDate
              ? 'Click another date for range, or Done'
              : 'Click a date (or pick 2 dates for range)'}
          </p>

          <div className="mb-1 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((day) => (
              <span
                key={day}
                className="py-1 text-[11px] font-medium text-neutral-400"
              >
                {day}
              </span>
            ))}
          </div>

          <div
            className="grid grid-cols-7 gap-1 text-center"
            onMouseLeave={() => setHoverDate(null)}
          >
            {days.map((day, idx) => {
              if (day === null) {
                return <span key={`empty-${idx}`} />;
              }
              const iso = toIsoDate(viewYear, viewMonth, day);
              const isEndpoint =
                iso === previewStart || iso === previewEnd;
              const isInRange =
                Boolean(previewStart && previewEnd) &&
                iso > previewStart &&
                iso < previewEnd;
              const isToday = iso === todayIso;

              return (
                <button
                  key={iso}
                  type="button"
                  onMouseEnter={() => {
                    if (anchorDate) setHoverDate(iso);
                  }}
                  onClick={() => handleDayClick(iso)}
                  className={`cursor-pointer rounded-md py-1.5 text-xs font-medium transition ${
                    isEndpoint
                      ? 'bg-neutral-900 text-white'
                      : isInRange
                        ? 'bg-neutral-200 text-neutral-900'
                        : isToday
                          ? 'bg-neutral-100 font-semibold text-neutral-900 hover:bg-neutral-200'
                          : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-100 pt-2">
            <button
              type="button"
              onClick={() => {
                setAnchorDate(null);
                setHoverDate(null);
                onChange({ fromDate: todayIso, toDate: todayIso });
                setOpen(false);
              }}
              className="cursor-pointer text-xs font-medium text-neutral-700 hover:text-neutral-900"
            >
              Today
            </button>
            <div className="flex items-center gap-3">
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setAnchorDate(null);
                    setHoverDate(null);
                    onChange({ fromDate: '', toDate: '' });
                    setOpen(false);
                  }}
                  className="cursor-pointer text-xs font-medium text-neutral-500 hover:text-neutral-800"
                >
                  Clear
                </button>
              )}
              {anchorDate && (
                <button
                  type="button"
                  onClick={() => {
                    setAnchorDate(null);
                    setHoverDate(null);
                    setOpen(false);
                  }}
                  className="cursor-pointer rounded bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
