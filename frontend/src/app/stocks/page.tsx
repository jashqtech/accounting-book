'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Loader } from '@/components/Loader';
import { Select } from '@/components/Select';
import { useAuthSession } from '@/hooks/useAuthSession';
import { fetchWithCache, getCached, invalidateCache } from '@/lib/cache';
import {
  apiFetch,
  CURRENCY_OPTIONS,
  formatAmount,
  StocksResponse,
} from '@/lib/api';

function formatDisplayDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB');
}

export default function StocksPage() {
  const { user, activeCompanyId, setActiveCompanyId } = useAuthSession();
  const [currency, setCurrency] = useState('INR');

  const [stocks, setStocks] = useState<StocksResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStocks = useCallback(
    async (companyId: string, curr: string, force = false) => {
      if (!companyId) return;
      const cacheKey = `stocks:${companyId}:${curr}`;
      if (force) {
        invalidateCache(cacheKey);
      }
      if (!getCached(cacheKey, 60_000)) {
        setLoading(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams({ companyId, currency: curr });
        const data = await fetchWithCache(
          cacheKey,
          () => apiFetch<StocksResponse>(`/reports/stocks?${params.toString()}`),
          60_000,
        );
        setStocks(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load stocks');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeCompanyId) return;
    let active = true;
    const cacheKey = `stocks:${activeCompanyId}:${currency}`;
    const cached = getCached<StocksResponse>(cacheKey, 60_000);
    Promise.resolve().then(() => {
      if (!active) return;
      if (cached) {
        setStocks(cached);
        setError(null);
        return;
      }
      void loadStocks(activeCompanyId, currency);
    });
    return () => {
      active = false;
    };
  }, [activeCompanyId, currency, loadStocks]);

  const handleExportCsv = () => {
    if (!stocks) return;
    const header = [
      'Tran Id',
      'Date',
      'Particular',
      'Narration',
      'Cr Amount',
      'Dr Amount',
      'Balance',
    ];
    const dataRows = stocks.rows.map((r) => [
      r.tranId,
      formatDisplayDate(r.date),
      r.particular,
      r.narration,
      r.crAmount ? formatAmount(r.crAmount) : '',
      r.drAmount ? formatAmount(r.drAmount) : '',
      `${formatAmount(r.balance)} ${r.balanceType}`,
    ]);
    const totalRow = [
      '',
      '',
      '',
      'Total',
      formatAmount(stocks.totals.crAmount),
      formatAmount(stocks.totals.drAmount),
      `${formatAmount(stocks.totals.balance)} ${stocks.totals.balanceType}`,
    ];
    const csv = [header, ...dataRows, totalRow]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
      )
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `stocks-${currency}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!user) return null;

  return (
    <AppShell
      user={user}
      activeCompanyId={activeCompanyId}
      onCompanyChange={(companyId) => setActiveCompanyId(companyId)}
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-neutral-900">Stocks</h2>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Filter Bar */}
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Currency
                </label>
                <Select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="min-w-[180px]"
                >
                  <option value="ALL">All Currencies</option>
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>

              <button
                type="button"
                onClick={() => void loadStocks(activeCompanyId, currency, true)}
                className="cursor-pointer rounded-lg border border-neutral-300 px-3.5 py-2 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50"
              >
                Refresh
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={!stocks || stocks.rows.length === 0}
                className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                disabled={!stocks || stocks.rows.length === 0}
                className="cursor-pointer rounded-lg bg-neutral-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                PDF
              </button>
            </div>

            {stocks && (
              <div className="text-sm font-semibold text-neutral-700">
                Total Balance ({stocks.currency}) :{' '}
                <span
                  className={
                    stocks.totals.balanceType === 'Dr'
                      ? 'text-red-600'
                      : 'text-emerald-700'
                  }
                >
                  {formatAmount(stocks.totals.balance)}{' '}
                  {stocks.totals.balanceType}
                </span>
              </div>
            )}
          </div>

          {/* Ledger-style Stocks Table */}
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse border border-neutral-200 text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-700">
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Tran Id
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Date
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Particular
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Narration
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5 text-right">
                    Cr Amount
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5 text-right">
                    Dr Amount
                  </th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center">
                      <Loader compact message="Loading stocks..." />
                    </td>
                  </tr>
                ) : !stocks || stocks.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-8 text-center text-sm text-neutral-500"
                    >
                      No approved transactions found for {currency}.
                    </td>
                  </tr>
                ) : (
                  <>
                    {stocks.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-neutral-50/80">
                        <td className="border-r border-neutral-200 px-3 py-2 font-mono text-xs text-neutral-700">
                          {row.tranId}
                        </td>
                        <td className="whitespace-nowrap border-r border-neutral-200 px-3 py-2 font-medium text-neutral-900">
                          {formatDisplayDate(row.date)}
                        </td>
                        <td className="border-r border-neutral-200 px-3 py-2 text-neutral-800">
                          {row.particular}
                        </td>
                        <td className="border-r border-neutral-200 px-3 py-2 font-mono text-xs text-neutral-700">
                          {row.narration}
                        </td>
                        <td className="border-r border-neutral-200 px-3 py-2 text-right text-neutral-800">
                          {row.crAmount !== 0 ? formatAmount(row.crAmount) : ''}
                        </td>
                        <td className="border-r border-neutral-200 px-3 py-2 text-right text-neutral-800">
                          {row.drAmount !== 0 ? formatAmount(row.drAmount) : ''}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-neutral-900">
                          {formatAmount(row.balance)} {row.balanceType}
                        </td>
                      </tr>
                    ))}

                    <tr className="border-t-2 border-neutral-300 bg-neutral-50 font-semibold text-neutral-900">
                      <td className="border-r border-neutral-200 px-3 py-2.5" />
                      <td className="border-r border-neutral-200 px-3 py-2.5" />
                      <td className="border-r border-neutral-200 px-3 py-2.5" />
                      <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                        Total :
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                        {formatAmount(stocks.totals.crAmount)}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                        {formatAmount(stocks.totals.drAmount)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {formatAmount(stocks.totals.balance)}{' '}
                        {stocks.totals.balanceType}
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
