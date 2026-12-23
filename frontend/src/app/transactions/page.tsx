'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { DatePicker } from '@/components/DatePicker';
import { Loader } from '@/components/Loader';
import { Select } from '@/components/Select';
import { useAuthSession } from '@/hooks/useAuthSession';
import { fetchWithCache, getCached, invalidateCache } from '@/lib/cache';
import {
  AccountOption,
  apiFetch,
  BASE_CURRENCY,
  CURRENCY_OPTIONS,
  formatAmount,
  formatDotNumberFromValue,
  formatDotNumberInput,
  formatFxRate,
  formatSignedDotNumberFromValue,
  formatSignedDotNumberInput,
  parseNumericInput,
  TransactionRecord,
  TransactionStatus,
} from '@/lib/api';

type StatusFilter = 'ALL' | TransactionStatus;

const FX_RATES_STORAGE_PREFIX = 'accbooks_fx_rates:';

function readStoredFxRates(companyId: string): Record<string, string> {
  if (typeof window === 'undefined' || !companyId) return {};
  try {
    const raw = localStorage.getItem(`${FX_RATES_STORAGE_PREFIX}${companyId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed)) {
      const str = String(val ?? '').trim();
      const num = parseFloat(str);
      if (key !== BASE_CURRENCY && !Number.isNaN(num) && num > 0) {
        result[key] = str;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeStoredFxRates(companyId: string, rates: Record<string, string>) {
  if (typeof window === 'undefined' || !companyId) return;
  try {
    localStorage.setItem(
      `${FX_RATES_STORAGE_PREFIX}${companyId}`,
      JSON.stringify(rates),
    );
  } catch {
    // ignore storage errors
  }
}

function todayInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitizePositiveDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dotIndex = cleaned.indexOf('.');
  return dotIndex === -1
    ? cleaned
    : `${cleaned.slice(0, dotIndex + 1)}${cleaned.slice(dotIndex + 1).replace(/\./g, '')}`;
}

function getEffectiveBaseAmount(
  amountStr: string,
  currency: string,
  exchangeRateStr: string,
): number {
  const amount = parseNumericInput(amountStr);
  if (Number.isNaN(amount) || amount === 0) return 0;
  if (currency === BASE_CURRENCY) return amount;
  const rate = parseFloat(exchangeRateStr);
  if (Number.isNaN(rate) || rate <= 0) return amount;
  return Number((amount * rate).toFixed(3));
}

function calcCommission(baseAmount: number, rateStr: string): string {
  const rate = parseNumericInput(rateStr);
  if (Number.isNaN(baseAmount) || Number.isNaN(rate) || baseAmount === 0 || rate === 0) {
    return '0.000';
  }
  return formatSignedDotNumberFromValue(
    Number(((baseAmount * rate) / 100000).toFixed(3)),
  );
}

function calcRate(baseAmount: number, commissionStr: string): string {
  const commission = parseNumericInput(commissionStr);
  if (Number.isNaN(baseAmount) || Number.isNaN(commission) || baseAmount === 0 || commission === 0) {
    return '0.000';
  }
  return formatSignedDotNumberFromValue(
    Number(((commission * 100000) / baseAmount).toFixed(3)),
  );
}

function formatDisplayDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB');
}

function isBrokerageAccount(acc: AccountOption): boolean {
  const nameLower = acc.name.toLowerCase().replace(/\s+/g, '');
  return (
    acc.groupName.toLowerCase() === 'brokerage' ||
    nameLower === 'brokragea/c' ||
    nameLower === 'brokeragea/c'
  );
}

export default function TransactionsPage() {
  const { user, activeCompanyId, setActiveCompanyId } = useAuthSession();

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [search, setSearch] = useState('');

  // Form fields
  const amountInputRef = useRef<HTMLInputElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState('');

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setDate((prev) => prev || todayInputValue());
    });
    return () => {
      active = false;
    };
  }, []);
  const [token, setToken] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<string>(BASE_CURRENCY);
  const [exchangeRate, setExchangeRate] = useState('1');
  const [fxRates, setFxRates] = useState<Record<string, string>>({});
  const [debitAccountId, setDebitAccountId] = useState('');
  const [debitRate, setDebitRate] = useState('0.000');
  const [debitCommission, setDebitCommission] = useState('0.000');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [creditRate, setCreditRate] = useState('0.000');
  const [creditCommission, setCreditCommission] = useState('0.000');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const raw = input.value;
    const cursorPos = input.selectionStart ?? raw.length;
    const digitsAfterCursor = raw
      .slice(cursorPos)
      .replace(/[^0-9]/g, '').length;

    const formatted = formatDotNumberInput(raw);
    setAmount(formatted);
    const baseAmt = getEffectiveBaseAmount(formatted, currency, exchangeRate);
    setDebitCommission(calcCommission(baseAmt, debitRate));
    setCreditCommission(calcCommission(baseAmt, creditRate));

    requestAnimationFrame(() => {
      const el = amountInputRef.current;
      if (!el) return;
      if (digitsAfterCursor === 0) {
        el.setSelectionRange(formatted.length, formatted.length);
        return;
      }
      let count = 0;
      let nextPos = 0;
      for (let i = formatted.length - 1; i >= 0; i--) {
        if (/[0-9]/.test(formatted[i])) {
          count++;
        }
        if (count >= digitsAfterCursor) {
          nextPos = i;
          break;
        }
      }
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const persistFxRateForCurrency = useCallback(
    (curr: string, rateStr: string) => {
      if (!activeCompanyId || curr === BASE_CURRENCY) return;
      const parsed = parseFloat(rateStr);
      if (Number.isNaN(parsed) || parsed <= 0) return;
      setFxRates((prev) => {
        const next = { ...prev, [curr]: rateStr };
        writeStoredFxRates(activeCompanyId, next);
        return next;
      });
    },
    [activeCompanyId],
  );

  const handleCurrencyChange = (nextCurrency: string) => {
    setCurrency(nextCurrency);
    const nextFx =
      nextCurrency === BASE_CURRENCY ? '1' : (fxRates[nextCurrency] ?? '1');
    setExchangeRate(nextFx);
    const baseAmt = getEffectiveBaseAmount(amount, nextCurrency, nextFx);
    setDebitCommission(calcCommission(baseAmt, debitRate));
    setCreditCommission(calcCommission(baseAmt, creditRate));
  };

  const handleExchangeRateChange = (val: string) => {
    const clean = sanitizePositiveDecimalInput(val);
    setExchangeRate(clean);
    persistFxRateForCurrency(currency, clean);
    const baseAmt = getEffectiveBaseAmount(amount, currency, clean);
    setDebitCommission(calcCommission(baseAmt, debitRate));
    setCreditCommission(calcCommission(baseAmt, creditRate));
  };

  const handleDebitRateChange = (val: string) => {
    const formatted = formatSignedDotNumberInput(val);
    setDebitRate(formatted);
    const baseAmt = getEffectiveBaseAmount(amount, currency, exchangeRate);
    setDebitCommission(calcCommission(baseAmt, formatted));
  };

  const handleDebitCommissionChange = (val: string) => {
    const formatted = formatSignedDotNumberInput(val);
    setDebitCommission(formatted);
    const baseAmt = getEffectiveBaseAmount(amount, currency, exchangeRate);
    setDebitRate(calcRate(baseAmt, formatted));
  };

  const handleCreditRateChange = (val: string) => {
    const formatted = formatSignedDotNumberInput(val);
    setCreditRate(formatted);
    const baseAmt = getEffectiveBaseAmount(amount, currency, exchangeRate);
    setCreditCommission(calcCommission(baseAmt, formatted));
  };

  const handleCreditCommissionChange = (val: string) => {
    const formatted = formatSignedDotNumberInput(val);
    setCreditCommission(formatted);
    const baseAmt = getEffectiveBaseAmount(amount, currency, exchangeRate);
    setCreditRate(calcRate(baseAmt, formatted));
  };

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load accounts');
    }
  }, []);

  const loadTransactions = useCallback(
    async (
      companyId: string,
      status: StatusFilter,
      searchTerm: string,
      force = false,
    ) => {
      if (!companyId) return;
      const trimmed = searchTerm.trim();
      const cacheKey = `transactions:${companyId}:${status}:${trimmed}`;
      if (force) {
        invalidateCache(`transactions:${companyId}`);
      }
      if (!getCached(cacheKey, 60_000)) {
        setLoadingList(true);
      }
      try {
        const params = new URLSearchParams({ companyId });
        if (status !== 'ALL') params.set('status', status);
        if (trimmed) params.set('search', trimmed);

        const data = await fetchWithCache(
          cacheKey,
          () => apiFetch<TransactionRecord[]>(`/transactions?${params.toString()}`),
          60_000,
        );
        setTransactions(data);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load transactions',
        );
      } finally {
        setLoadingList(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeCompanyId) return;
    let active = true;
    const localRates = readStoredFxRates(activeCompanyId);
    Promise.resolve().then(() => {
      if (!active) return;
      setFxRates(localRates);
      void loadAccounts(activeCompanyId);
      void apiFetch<Record<string, number>>(
        `/transactions/fx-rates?companyId=${encodeURIComponent(activeCompanyId)}`,
      )
        .then((remoteRates) => {
          if (!active) return;
          const merged: Record<string, string> = { ...localRates };
          for (const [curr, rate] of Object.entries(remoteRates)) {
            if (curr !== BASE_CURRENCY && rate > 0) {
              merged[curr] = String(rate);
            }
          }
          setFxRates(merged);
          writeStoredFxRates(activeCompanyId, merged);
        })
        .catch(() => {
          // Keep locally cached FX rates on fetch error
        });
    });
    return () => {
      active = false;
    };
  }, [activeCompanyId, loadAccounts]);

  useEffect(() => {
    if (!activeCompanyId) return;
    const trimmed = search.trim();
    const cacheKey = `transactions:${activeCompanyId}:${statusFilter}:${trimmed}`;
    const cached = getCached<TransactionRecord[]>(cacheKey, 60_000);
    if (cached) {
      Promise.resolve().then(() => setTransactions(cached));
      return;
    }
    const timer = setTimeout(() => {
      void loadTransactions(activeCompanyId, statusFilter, search);
    }, 150);
    return () => clearTimeout(timer);
  }, [activeCompanyId, statusFilter, search, loadTransactions]);

  const resetForm = () => {
    setEditingId(null);
    setDate(todayInputValue());
    setToken('');
    setAmount('');
    setCurrency(BASE_CURRENCY);
    setExchangeRate('1');
    setDebitAccountId('');
    setDebitRate('0.000');
    setDebitCommission('0.000');
    setCreditAccountId('');
    setCreditRate('0.000');
    setCreditCommission('0.000');
    setRemarks('');
    setError(null);
  };

  const startEdit = (tx: TransactionRecord) => {
    setError(null);
    setEditingId(tx.id);
    setDate(tx.date.slice(0, 10));
    setToken(tx.token);
    setAmount(formatDotNumberFromValue(tx.amount));
    const txCurrency = tx.currency || BASE_CURRENCY;
    setCurrency(txCurrency);
    setExchangeRate(
      txCurrency === BASE_CURRENCY
        ? '1'
        : formatFxRate(tx.exchangeRate || '1'),
    );
    setDebitAccountId(tx.debitAccountId);
    setDebitRate(formatSignedDotNumberFromValue(tx.debitRate || '0'));
    setDebitCommission(
      formatSignedDotNumberFromValue(tx.debitCommission || '0'),
    );
    setCreditAccountId(tx.creditAccountId);
    setCreditRate(formatSignedDotNumberFromValue(tx.creditRate || '0'));
    setCreditCommission(
      formatSignedDotNumberFromValue(tx.creditCommission || '0'),
    );
    setRemarks(tx.remarks ?? '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId) return;

    setError(null);
    const parsedAmount = parseNumericInput(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }
    if (!debitAccountId || !creditAccountId) {
      setError('Please select both Debit and Credit accounts.');
      return;
    }
    if (debitAccountId === creditAccountId) {
      setError('Debit and Credit accounts must be different.');
      return;
    }

    setSubmitting(true);
    try {
      const parsedFx =
        currency === BASE_CURRENCY ? 1 : parseFloat(exchangeRate);
      if (Number.isNaN(parsedFx) || parsedFx <= 0) {
        setError('Please enter a valid exchange rate greater than 0.');
        setSubmitting(false);
        return;
      }

      const payload = {
        date: `${date}T00:00:00.000Z`,
        token,
        amount: parsedAmount,
        currency,
        exchangeRate: parsedFx,
        debitAccountId,
        debitRate: parseNumericInput(debitRate) || 0,
        creditAccountId,
        creditRate: parseNumericInput(creditRate) || 0,
        remarks,
      };

      if (editingId) {
        await apiFetch<TransactionRecord>(`/transactions/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch<TransactionRecord>('/transactions', {
          method: 'POST',
          body: JSON.stringify({
            companyId: activeCompanyId,
            ...payload,
          }),
        });
      }

      persistFxRateForCurrency(currency, String(parsedFx));
      invalidateCache(`transactions:${activeCompanyId}`);
      invalidateCache(`ledger:${activeCompanyId}`);
      invalidateCache(`stocks:${activeCompanyId}`);
      resetForm();
      await loadTransactions(activeCompanyId, statusFilter, search, true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save transaction',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (
    id: string,
    nextStatus: TransactionStatus,
  ) => {
    if (
      nextStatus === 'DELETED' &&
      !confirm('Move this transaction to Deleted?')
    ) {
      return;
    }
    try {
      await apiFetch<TransactionRecord>(`/transactions/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (editingId === id && nextStatus === 'DELETED') {
        resetForm();
      }
      invalidateCache(`transactions:${activeCompanyId}`);
      invalidateCache(`ledger:${activeCompanyId}`);
      invalidateCache(`stocks:${activeCompanyId}`);
      await loadTransactions(activeCompanyId, statusFilter, search, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Date',
      'Token Details',
      'Amount',
      'Currency',
      'Debit',
      'Debit Rate',
      'Debit Commission',
      'Credit',
      'Credit Rate',
      'Credit Commission',
      'Remarks',
      'Status',
    ];
    const rows = transactions.map((tx) => [
      formatDisplayDate(tx.date),
      tx.token,
      formatAmount(tx.amount),
      tx.currency || BASE_CURRENCY,
      tx.debitAccount.name,
      formatAmount(tx.debitRate),
      formatAmount(tx.debitCommission),
      tx.creditAccount.name,
      formatAmount(tx.creditRate),
      formatAmount(tx.creditCommission),
      tx.remarks ?? '',
      tx.status,
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
      )
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `transactions-${todayInputValue()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!user) {
    return null;
  }

  return (
    <AppShell
      user={user}
      activeCompanyId={activeCompanyId}
      onCompanyChange={(companyId) => {
        setActiveCompanyId(companyId);
        resetForm();
      }}
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-neutral-900">
            Transactions
          </h2>
          {editingId && (
            <span className="rounded-full bg-neutral-900 px-3 py-1 text-xs font-medium text-white">
              Editing entry
            </span>
          )}
        </div>

        {/* Transaction Entry Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"
        >
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Row 1: Date, Token, Amount, Currency, FX Rate */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Date
              </label>
              <DatePicker value={date} onChange={setDate} required />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Token (Transaction ID)
              </label>
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste token / ID"
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Amount
              </label>
              <input
                ref={amountInputRef}
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={handleAmountChange}
                placeholder="e.g. 100.000"
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Currency
              </label>
              <Select
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                FX Rate (to AED)
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={currency === BASE_CURRENCY}
                value={exchangeRate}
                onChange={(e) => handleExchangeRateChange(e.target.value)}
                placeholder="1"
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 disabled:bg-neutral-50 disabled:text-neutral-500"
              />
              {currency !== BASE_CURRENCY && amount && (
                <p className="mt-1 text-[11px] font-medium text-neutral-600">
                  AED:{' '}
                  {formatAmount(
                    getEffectiveBaseAmount(amount, currency, exchangeRate),
                  )}
                </p>
              )}
            </div>
          </div>

          {/* Row 2: Debit + Credit */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-5">
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Debit
                </label>
                <Select
                  required
                  value={debitAccountId}
                  onChange={(e) => setDebitAccountId(e.target.value)}
                >
                  <option value="">Select account...</option>
                  {accounts
                    .filter((acc) => !isBrokerageAccount(acc))
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                </Select>
              </div>

              <div className="col-span-3">
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Rate (/1L)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={debitRate}
                  onChange={(e) => handleDebitRateChange(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                />
              </div>

              <div className="col-span-4">
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Debit Commission
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={debitCommission}
                  onChange={(e) => handleDebitCommissionChange(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-5">
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Credit
                </label>
                <Select
                  required
                  value={creditAccountId}
                  onChange={(e) => setCreditAccountId(e.target.value)}
                >
                  <option value="">Select account...</option>
                  {accounts
                    .filter((acc) => !isBrokerageAccount(acc))
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                </Select>
              </div>

              <div className="col-span-3">
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Rate (/1L)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={creditRate}
                  onChange={(e) => handleCreditRateChange(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                />
              </div>

              <div className="col-span-4">
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Credit Commission
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={creditCommission}
                  onChange={(e) => handleCreditCommissionChange(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                />
              </div>
            </div>
          </div>

          {/* Row 3: Remarks & Actions */}
          <div className="mt-4 flex flex-col gap-4 border-t border-neutral-100 pt-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Remarks
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional remarks"
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">


              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="cursor-pointer rounded-lg border border-neutral-300 px-3.5 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50"
                >
                  {editingId ? 'Cancel Edit' : 'Reset'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="cursor-pointer rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting
                    ? 'Saving...'
                    : editingId
                      ? 'Update Entry'
                      : '+ Add Entry'}
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* Entries List Card */}
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`${transactions.length} records...`}
                className="w-64 rounded-full border border-neutral-300 px-4 py-1.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={transactions.length === 0}
                className="cursor-pointer rounded-lg bg-neutral-800 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                CSV
              </button>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-neutral-100 p-1">
              {(['ALL', 'APPROVED', 'PENDING', 'DELETED'] as StatusFilter[]).map(
                (tab) => {
                  const active = statusFilter === tab;
                  const label = tab.charAt(0) + tab.slice(1).toLowerCase();
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${active
                          ? 'bg-neutral-900 text-white shadow-sm'
                          : 'text-neutral-600 hover:text-neutral-950'
                        }`}
                    >
                      {label}
                    </button>
                  );
                },
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-600">
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Token Details</th>
                  <th className="px-3 py-2.5 text-right">Amount (AED)</th>
                  <th className="px-3 py-2.5">Debit</th>
                  <th className="px-3 py-2.5 text-right">Rate</th>
                  <th className="px-3 py-2.5 text-right">Commission</th>
                  <th className="px-3 py-2.5">Credit</th>
                  <th className="px-3 py-2.5 text-right">Rate</th>
                  <th className="px-3 py-2.5 text-right">Commission</th>
                  <th className="px-3 py-2.5">Remarks</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                  <th className="px-3 py-2.5">Currency</th>
                  <th className="px-3 py-2.5 text-right">FX Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {loadingList ? (
                  <tr>
                    <td colSpan={14} className="px-3 py-8 text-center">
                      <Loader compact message="Loading transactions..." />
                    </td>
                  </tr>
                ) : transactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={14}
                      className="px-3 py-8 text-center text-sm text-neutral-500"
                    >
                      No transactions found.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-neutral-50/80">
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium text-neutral-900">
                        {formatDisplayDate(tx.date)}
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-2.5 font-mono text-xs text-neutral-800">
                        {tx.token}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-neutral-900">
                        {formatAmount(
                          Number(tx.convertedAmount) > 0
                            ? tx.convertedAmount
                            : tx.amount,
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium text-neutral-800">
                        {tx.debitAccount.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-neutral-600">
                        {formatAmount(tx.debitRate)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-neutral-700">
                        {formatAmount(tx.debitCommission)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium text-neutral-800">
                        {tx.creditAccount.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-neutral-600">
                        {formatAmount(tx.creditRate)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-neutral-700">
                        {formatAmount(tx.creditCommission)}
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-2.5 text-neutral-600">
                        {tx.remarks ?? ''}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {tx.status === 'PENDING' ? (
                          <button
                            type="button"
                            title="Click to approve"
                            onClick={() =>
                              void handleStatusChange(tx.id, 'APPROVED')
                            }
                            className="inline-block cursor-pointer rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 transition hover:bg-emerald-100 hover:text-emerald-800"
                          >
                            PENDING
                          </button>
                        ) : (
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${tx.status === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-red-100 text-red-700'
                              }`}
                          >
                            {tx.status}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {tx.status === 'DELETED' ? (
                          <button
                            type="button"
                            title="Restore entry"
                            onClick={() =>
                              void handleStatusChange(tx.id, 'PENDING')
                            }
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-800 transition hover:bg-neutral-100"
                          >
                            <svg
                              viewBox="0 0 20 20"
                              fill="currentColor"
                              className="h-3.5 w-3.5"
                            >
                              <path
                                fillRule="evenodd"
                                d="M7.793 2.232a.75.75 0 01-.025 1.06L3.622 7.25h10.003a5.375 5.375 0 010 10.75H10.75a.75.75 0 010-1.5h2.875a3.875 3.875 0 000-7.75H3.622l4.146 3.957a.75.75 0 01-1.036 1.085l-5.5-5.25a.75.75 0 010-1.085l5.5-5.25a.75.75 0 011.06.025z"
                                clipRule="evenodd"
                              />
                            </svg>
                            Restore
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              title="Edit entry"
                              onClick={() => startEdit(tx)}
                              className="cursor-pointer rounded-md p-1.5 text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900"
                            >
                              <svg
                                viewBox="0 0 20 20"
                                fill="currentColor"
                                className="h-4 w-4"
                              >
                                <path d="M5.433 13.917l1.262-3.155A4 4 0 017.58 9.42l6.92-6.918a2.121 2.121 0 013 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 01-.65-.65z" />
                                <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0010 3H4.75A2.75 2.75 0 002 5.75v9.5A2.75 2.75 0 004.75 18h9.5A2.75 2.75 0 0017 15.25V10a.75.75 0 00-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              title="Delete entry"
                              onClick={() =>
                                void handleStatusChange(tx.id, 'DELETED')
                              }
                              className="cursor-pointer rounded-md p-1.5 text-red-600 transition hover:bg-red-50 hover:text-red-700"
                            >
                              <svg
                                viewBox="0 0 20 20"
                                fill="currentColor"
                                className="h-4 w-4"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-neutral-700">
                        {tx.currency || BASE_CURRENCY}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-neutral-600">
                        {formatFxRate(tx.exchangeRate || 1)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
