'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { DatePicker } from '@/components/DatePicker';
import { Loader } from '@/components/Loader';
import { Select } from '@/components/Select';
import { useAuthSession } from '@/hooks/useAuthSession';
import { fetchWithCache, getCached, invalidateCache } from '@/lib/cache';
import {
  AccountOption,
  apiFetch,
  formatAmount,
  LedgerResponse,
} from '@/lib/api';

function formatDisplayDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB');
}

export default function LedgerReportPage() {
  const { user, activeCompanyId, setActiveCompanyId } = useAuthSession();

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showNarration, setShowNarration] = useState(true);

  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setFromDate((prev) => prev || new Date().toISOString().slice(0, 10));
    });
    return () => {
      active = false;
    };
  }, []);

  const loadAccounts = useCallback(async (companyId: string) => {
    if (!companyId) return;
    try {
      const data = await fetchWithCache(
        `accounts:${companyId}`,
        () =>
          apiFetch<AccountOption[]>(
            `/accounts?companyId=${encodeURIComponent(companyId)}`,
          ),
        120_000,
      );
      setAccounts(data);
      setSelectedAccountId((prev) =>
        data.some((a) => a.id === prev) ? prev : '',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load accounts');
    }
  }, []);

  const loadLedger = useCallback(
    async (
      companyId: string,
      accountId: string,
      from: string,
      to: string,
      force = false,
    ) => {
      if (!companyId || !accountId) {
        setLedger(null);
        return;
      }
      const cacheKey = `ledger:${companyId}:${accountId}:${from}:${to}`;
      if (force) {
        invalidateCache(cacheKey);
      }
      if (!getCached(cacheKey, 30_000)) {
        setLoading(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams({ companyId, accountId });
        if (from) params.set('fromDate', from);
        if (to) params.set('toDate', to);
        const data = await fetchWithCache(
          cacheKey,
          () => apiFetch<LedgerResponse>(`/reports/ledger?${params.toString()}`),
          30_000,
        );
        setLedger(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load ledger');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeCompanyId) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      void loadAccounts(activeCompanyId);
    });
    return () => {
      active = false;
    };
  }, [activeCompanyId, loadAccounts]);

  useEffect(() => {
    if (!activeCompanyId || !selectedAccountId) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      void loadLedger(activeCompanyId, selectedAccountId, fromDate, toDate);
    });
    return () => {
      active = false;
    };
  }, [activeCompanyId, selectedAccountId, fromDate, toDate, loadLedger]);

  const handleExportCsv = () => {
    if (!ledger) return;
    const header = [
      'Tran Id',
      'Date',
      'Particular',
      ...(showNarration ? ['Narration'] : []),
      'Brokerage',
      'Cr Amount',
      'Dr Amount',
      'Balance',
    ];
    const openingRow = [
      '',
      '',
      'Opening Balance',
      ...(showNarration ? ['Opening Balance'] : []),
      '',
      ledger.openingBalance.type === 'Cr'
        ? formatAmount(ledger.openingBalance.amount)
        : '',
      ledger.openingBalance.type === 'Dr'
        ? formatAmount(ledger.openingBalance.amount)
        : '',
      `${formatAmount(ledger.openingBalance.amount)} ${ledger.openingBalance.type}`,
    ];
    const dataRows = ledger.rows.map((r) => [
      r.tranId,
      formatDisplayDate(r.date),
      r.particular,
      ...(showNarration ? [r.narration] : []),
      r.brokerage ? formatAmount(r.brokerage) : '',
      r.crAmount ? formatAmount(r.crAmount) : '',
      r.drAmount ? formatAmount(r.drAmount) : '',
      `${formatAmount(r.balance)} ${r.balanceType}`,
    ]);
    const totalRow = [
      '',
      '',
      'Total',
      ...(showNarration ? [''] : []),
      formatAmount(ledger.totals.brokerage),
      formatAmount(ledger.totals.crAmount),
      formatAmount(ledger.totals.drAmount),
      `${formatAmount(ledger.totals.balance)} ${ledger.totals.balanceType}`,
    ];

    const csv = [header, openingRow, ...dataRows, totalRow]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
      )
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ledger-${ledger.account.name}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!user) return null;

  return (
    <AppShell
      user={user}
      activeCompanyId={activeCompanyId}
      onCompanyChange={(companyId) => {
        setActiveCompanyId(companyId);
        setSelectedAccountId('');
        setLedger(null);
      }}
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-neutral-900">
            Ledger Report
          </h2>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Filters Bar */}
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Account
                </label>
                <Select
                  autoComplete="off"
                  value={selectedAccountId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedAccountId(nextId);
                    if (!nextId) setLedger(null);
                  }}
                  className="min-w-[200px]"
                >
                  <option value="">Select account...</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="w-40">
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  From Date
                </label>
                <DatePicker
                  value={fromDate}
                  maxDate={toDate || undefined}
                  onChange={(nextFrom) => {
                    setFromDate(nextFrom);
                    if (toDate && nextFrom && nextFrom > toDate) {
                      setToDate('');
                    }
                  }}
                />
              </div>

              <div className="w-40">
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  To Date
                </label>
                <DatePicker
                  value={toDate}
                  minDate={fromDate || undefined}
                  onChange={(nextTo) => {
                    if (fromDate && nextTo && nextTo < fromDate) return;
                    setToDate(nextTo);
                  }}
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm font-medium text-neutral-700">
                <input
                  type="checkbox"
                  checked={showNarration}
                  onChange={(e) => setShowNarration(e.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-neutral-900"
                />
                Narration
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void loadLedger(
                      activeCompanyId,
                      selectedAccountId,
                      fromDate,
                      toDate,
                      true,
                    )
                  }
                  className="cursor-pointer rounded-lg border border-neutral-300 px-3 py-2 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={!ledger}
                  className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={!ledger}
                  className="cursor-pointer rounded-lg bg-neutral-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  PDF
                </button>
              </div>
            </div>

            {ledger && (
              <div className="text-sm font-semibold text-neutral-700">
                Total Balance :{' '}
                <span
                  className={
                    ledger.totals.balanceType === 'Dr'
                      ? 'text-red-600'
                      : 'text-emerald-700'
                  }
                >
                  {formatAmount(ledger.totals.balance)} {ledger.totals.balanceType}
                </span>
              </div>
            )}
          </div>

          {/* Ledger Table */}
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
                  {showNarration && (
                    <th className="border-r border-neutral-200 px-3 py-2.5">
                      Narration
                    </th>
                  )}
                  <th className="border-r border-neutral-200 px-3 py-2.5 text-right">
                    Brokerage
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
                    <td
                      colSpan={showNarration ? 8 : 7}
                      className="px-3 py-8 text-center"
                    >
                      <Loader compact message="Loading ledger..." />
                    </td>
                  </tr>
                ) : !ledger ? (
                  <tr>
                    <td
                      colSpan={showNarration ? 8 : 7}
                      className="px-3 py-8 text-center text-sm text-neutral-500"
                    >
                      Select an account to view its ledger report.
                    </td>
                  </tr>
                ) : (
                  <>
                    {/* Opening Balance Row */}
                    <tr className="bg-neutral-50/50">
                      <td className="border-r border-neutral-200 px-3 py-2" />
                      <td className="border-r border-neutral-200 px-3 py-2" />
                      <td className="border-r border-neutral-200 px-3 py-2 font-medium text-neutral-800">
                        Opening Balance
                      </td>
                      {showNarration && (
                        <td className="border-r border-neutral-200 px-3 py-2 text-neutral-600">
                          Opening Balance
                        </td>
                      )}
                      <td className="border-r border-neutral-200 px-3 py-2" />
                      <td className="border-r border-neutral-200 px-3 py-2 text-right font-medium text-neutral-800">
                        {ledger.openingBalance.type === 'Cr' &&
                        ledger.openingBalance.amount > 0
                          ? formatAmount(ledger.openingBalance.amount)
                          : ''}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 text-right font-medium text-neutral-800">
                        {ledger.openingBalance.type === 'Dr' &&
                        ledger.openingBalance.amount > 0
                          ? formatAmount(ledger.openingBalance.amount)
                          : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-neutral-900">
                        {formatAmount(ledger.openingBalance.amount)}{' '}
                        {ledger.openingBalance.type}
                      </td>
                    </tr>

                    {ledger.rows.map((row) => (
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
                        {showNarration && (
                          <td className="border-r border-neutral-200 px-3 py-2 font-mono text-xs text-neutral-700">
                            {row.narration}
                          </td>
                        )}
                        <td className="border-r border-neutral-200 px-3 py-2 text-right text-neutral-700">
                          {row.brokerage !== 0
                            ? formatAmount(row.brokerage)
                            : ''}
                        </td>
                        <td className="border-r border-neutral-200 px-3 py-2 text-right text-neutral-800">
                          {row.crAmount !== 0
                            ? formatAmount(row.crAmount)
                            : ''}
                        </td>
                        <td className="border-r border-neutral-200 px-3 py-2 text-right text-neutral-800">
                          {row.drAmount !== 0
                            ? formatAmount(row.drAmount)
                            : ''}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-neutral-900">
                          {formatAmount(row.balance)} {row.balanceType}
                        </td>
                      </tr>
                    ))}

                    {/* Total Row */}
                    <tr className="border-t-2 border-neutral-300 bg-neutral-50 font-semibold text-neutral-900">
                      <td className="border-r border-neutral-200 px-3 py-2.5" />
                      <td className="border-r border-neutral-200 px-3 py-2.5" />
                      <td className="border-r border-neutral-200 px-3 py-2.5" />
                      {showNarration && (
                        <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                          Total :
                        </td>
                      )}
                      <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                        {formatAmount(ledger.totals.brokerage)}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                        {formatAmount(ledger.totals.crAmount)}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2.5 text-right">
                        {formatAmount(ledger.totals.drAmount)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {formatAmount(ledger.totals.balance)}{' '}
                        {ledger.totals.balanceType}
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
