'use client';

import { useEffect, useState } from 'react';

interface PrintMetaItem {
  label: string;
  value: string;
}

interface PrintReportHeaderProps {
  title: string;
  companyName?: string;
  meta?: PrintMetaItem[];
  summary?: {
    label: string;
    value: string;
    tone?: 'debit' | 'credit' | 'neutral';
  };
}

export function PrintReportHeader({
  title,
  companyName,
  meta = [],
  summary,
}: PrintReportHeaderProps) {
  const [printedOn, setPrintedOn] = useState('');

  useEffect(() => {
    let active = true;
    const label = new Date().toLocaleDateString('en-GB');
    Promise.resolve().then(() => {
      if (!active) return;
      setPrintedOn(label);
    });
    return () => {
      active = false;
    };
  }, []);

  const summaryColor =
    summary?.tone === 'debit'
      ? 'text-red-700'
      : summary?.tone === 'credit'
        ? 'text-emerald-700'
        : 'text-neutral-900';

  return (
    <div className="mb-4 hidden border-b-2 border-neutral-800 pb-3 print:block">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500">
            Accounting Book{companyName ? ` · ${companyName}` : ''}
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight text-neutral-950">
            {title}
          </h1>
        </div>

        <div className="text-right">
          {/* <p className="text-[10px] uppercase tracking-wide text-neutral-500">
            Printed on {printedOn}
          </p> */}
          {summary && (
            <p className="mt-1 text-xs font-semibold text-neutral-700">
              {summary.label}:{' '}
              <span className={`font-bold ${summaryColor}`}>
                {summary.value}
              </span>
            </p>
          )}
        </div>
      </div>

      {meta.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 border-t border-neutral-200 pt-2 text-xs">
          {meta
            .filter((item) => item.value)
            .map((item) => (
              <div key={item.label} className="flex items-center gap-1.5">
                <span className="font-medium text-neutral-500">
                  {item.label}:
                </span>
                <span className="font-semibold text-neutral-900">
                  {item.value}
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
