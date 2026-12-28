'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DatePicker } from '@/components/DatePicker';
import { Loader } from '@/components/Loader';
import { PrintReportHeader } from '@/components/PrintReportHeader';
import { Select } from '@/components/Select';
import { useAuthSession } from '@/hooks/useAuthSession';
import { fetchWithCache, getCached, invalidateCache, setCached } from '@/lib/cache';
import {
  downloadCsv,
  resolveCompanyName,
  sanitizeFileName,
} from '@/lib/export';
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

function toLocalIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function todayInputValue(): string {
  return toLocalIsoDate(new Date());
}

function getTransactionDateKey(isoDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(isoDate)) {
    return isoDate.slice(0, 10);
  }
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate.slice(0, 10);
  return toLocalIsoDate(d);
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
  if (
    Number.isNaN(baseAmount) ||
    Number.isNaN(rate) ||
    baseAmount === 0 ||
    rate === 0
  ) {
    return '0.000';
  }
  return formatSignedDotNumberFromValue(
    Number(((baseAmount * rate) / 100000).toFixed(3)),
  );
}

function calcRate(baseAmount: number, commissionStr: string): string {
  const commission = parseNumericInput(commissionStr);
  if (
    Number.isNaN(baseAmount) ||
    Number.isNaN(commission) ||
    baseAmount === 0 ||
    commission === 0
  ) {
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

function matchesTransactionFilters(
  tx: TransactionRecord,
  statusFilter: StatusFilter,
  searchTerm: string,
  dateFilter?: string,
): boolean {
  if (dateFilter && getTransactionDateKey(tx.date) !== dateFilter) {
    return false;
  }
  if (statusFilter === 'ALL' && tx.status === 'DELETED') {
    return false;
  }
  if (statusFilter !== 'ALL' && tx.status !== statusFilter) {
    return false;
  }
  const q = searchTerm.trim().toLowerCase();
  if (!q) return true;
  return (
    tx.token.toLowerCase().includes(q) ||
    (tx.remarks?.toLowerCase().includes(q) ?? false) ||
    tx.debitAccount.name.toLowerCase().includes(q) ||
    tx.creditAccount.name.toLowerCase().includes(q)
  );
}

function areTransactionsEqual(
  a: TransactionRecord[],
  b: TransactionRecord[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.status !== y.status ||
      x.date !== y.date ||
      x.token !== y.token ||
      x.amount !== y.amount ||
      x.convertedAmount !== y.convertedAmount ||
      x.currency !== y.currency ||
      x.exchangeRate !== y.exchangeRate ||
      x.debitAccountId !== y.debitAccountId ||
      x.creditAccountId !== y.creditAccountId ||
      x.debitRate !== y.debitRate ||
      x.creditRate !== y.creditRate ||
      x.debitCommission !== y.debitCommission ||
      x.creditCommission !== y.creditCommission ||
      (x.remarks ?? '') !== (y.remarks ?? '')
    ) {
      return false;
    }
  }
  return true;
}

export default function TransactionsPage() {
  const { user, activeCompanyId, setActiveCompanyId } = useAuthSession();

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [animatedTxId, setAnimatedTxId] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [search, setSearch] = useState('');

  // Form fields
  const amountInputRef = useRef<HTMLInputElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [todayDate, setTodayDate] = useState('');
  const [date, setDate] = useState('');

  useEffect(() => {
    let active = true;
    const today = todayInputValue();
    Promise.resolve().then(() => {
      if (!active) return;
      setTodayDate(today);
      setDate((prev) => prev || today);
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

  // Delete confirmation dialog state
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const highlightRow = useCallback((id: string) => {
    setAnimatedTxId(id);
    setTimeout(() => {
      setAnimatedTxId((prev) => (prev === id ? null : prev));
    }, 1400);
  }, []);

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
      options?: { force?: boolean; silent?: boolean },
    ) => {
      if (!companyId) return;
      const force = options?.force ?? false;
      const silent = options?.silent ?? false;
      const trimmed = searchTerm.trim();
      const today = todayInputValue();
      const cacheKey = `transactions:${companyId}:${today}:${status}:${trimmed}`;
      if (force) {
        invalidateCache(cacheKey);
      }
      if (!silent && !getCached(cacheKey, 60_000)) {
        setLoadingList(true);
      }
      try {
        const params = new URLSearchParams({ companyId, date: today });
        if (status !== 'ALL') params.set('status', status);
        if (trimmed) params.set('search', trimmed);

        const data = await fetchWithCache(
          cacheKey,
          async () => {
            const rows = await apiFetch<TransactionRecord[]>(
              `/transactions?${params.toString()}`,
            );
            return rows.filter((tx) =>
              matchesTransactionFilters(tx, status, trimmed, today),
            );
          },
          60_000,
        );
        setTransactions((prev) =>
          areTransactionsEqual(prev, data) ? prev : data,
        );
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : 'Failed to load transactions',
          );
        }
      } finally {
        if (!silent) {
          setLoadingList(false);
        }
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
    const today = todayInputValue();
    const cacheKey = `transactions:${activeCompanyId}:${today}:${statusFilter}:${trimmed}`;
    const cached = getCached<TransactionRecord[]>(cacheKey, 60_000);
    if (cached) {
      Promise.resolve().then(() => {
        setTransactions((prev) =>
          areTransactionsEqual(prev, cached) ? prev : cached,
        );
      });
      return;
    }
    if (!trimmed) {
      Promise.resolve().then(() => {
        void loadTransactions(activeCompanyId, statusFilter, search);
      });
      return;
    }
    const timer = setTimeout(() => {
      void loadTransactions(activeCompanyId, statusFilter, search);
    }, 150);
    return () => clearTimeout(timer);
  }, [activeCompanyId, statusFilter, search, loadTransactions]);

  const resetForm = (options?: { preserveCurrency?: boolean }) => {
    const preserveCurrency = options?.preserveCurrency ?? false;
    setEditingId(null);
    setDate(todayInputValue());
    setToken('');
    setAmount('');
    if (!preserveCurrency) {
      setCurrency(BASE_CURRENCY);
      setExchangeRate('1');
    }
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
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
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

      const trimmed = search.trim();
      const today = todayInputValue();
      const currentCacheKey = `transactions:${activeCompanyId}:${today}:${statusFilter}:${trimmed}`;

      if (editingId) {
        const updatedTx = await apiFetch<TransactionRecord>(
          `/transactions/${editingId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        );
        invalidateCache(`transactions:${activeCompanyId}`);
        invalidateCache(`ledger:${activeCompanyId}`);
        invalidateCache(`stocks:${activeCompanyId}`);
        setTransactions((prev) => {
          const next = prev
            .map((t) => (t.id === updatedTx.id ? updatedTx : t))
            .filter((t) =>
              matchesTransactionFilters(t, statusFilter, search, today),
            );
          setCached(currentCacheKey, next);
          return next;
        });
        if (matchesTransactionFilters(updatedTx, statusFilter, search, today)) {
          highlightRow(updatedTx.id);
        }
      } else {
        const createdTx = await apiFetch<TransactionRecord>('/transactions', {
          method: 'POST',
          body: JSON.stringify({
            companyId: activeCompanyId,
            ...payload,
          }),
        });
        invalidateCache(`transactions:${activeCompanyId}`);
        invalidateCache(`ledger:${activeCompanyId}`);
        invalidateCache(`stocks:${activeCompanyId}`);
        if (matchesTransactionFilters(createdTx, statusFilter, search, today)) {
          setTransactions((prev) => {
            const next = [createdTx, ...prev];
            setCached(currentCacheKey, next);
            return next;
          });
          highlightRow(createdTx.id);
        }
      }

      persistFxRateForCurrency(currency, String(parsedFx));
      resetForm({ preserveCurrency: true });
      // Silent background verification: only updates table if server state differs
      void loadTransactions(activeCompanyId, statusFilter, search, {
        silent: true,
        force: true,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save transaction',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const applyStatusUpdate = async (
    id: string,
    nextStatus: TransactionStatus,
  ) => {
    const updatedTx = await apiFetch<TransactionRecord>(
      `/transactions/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      },
    );
    if (editingId === id && nextStatus === 'DELETED') {
      resetForm();
    }
    invalidateCache(`transactions:${activeCompanyId}`);
    invalidateCache(`ledger:${activeCompanyId}`);
    invalidateCache(`stocks:${activeCompanyId}`);

    const trimmed = search.trim();
    const today = todayInputValue();
    const currentCacheKey = `transactions:${activeCompanyId}:${today}:${statusFilter}:${trimmed}`;
    setTransactions((prev) => {
      const mapped = prev
        .map((t) => (t.id === updatedTx.id ? updatedTx : t))
        .filter((t) =>
          matchesTransactionFilters(t, statusFilter, search, today),
        );
      setCached(currentCacheKey, mapped);
      return mapped;
    });
    if (matchesTransactionFilters(updatedTx, statusFilter, search, today)) {
      highlightRow(updatedTx.id);
    }

    void loadTransactions(activeCompanyId, statusFilter, search, {
      silent: true,
      force: true,
    });
  };

  const handleStatusChange = async (
    id: string,
    nextStatus: TransactionStatus,
  ) => {
    if (nextStatus === 'DELETED') {
      setDeleteTargetId(id);
      return;
    }
    try {
      await applyStatusUpdate(id, nextStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      await applyStatusUpdate(deleteTargetId, 'DELETED');
      setDeleteTargetId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete entry');
    } finally {
      setDeleting(false);
    }
  };

  const companyName = resolveCompanyName(user, activeCompanyId);

  const handleExportCsv = () => {
    const activeDate = todayDate || todayInputValue();
    const statusLabel =
      statusFilter === 'ALL' ? 'All (excl. Deleted)' : statusFilter;
    const metaRows: Array<Array<string | number>> = [
      ['Report', 'Transactions Report'],
      ...(companyName ? [['Company', companyName]] : []),
      ['Date', formatDisplayDate(activeDate)],
      ['Status Filter', statusLabel],
      ...(search.trim() ? [['Search', search.trim()]] : []),
      ['Total Records', transactions.length],
      [],
    ];
    const header = [
      'Date',
      'Token Details',
      'Amount',
      'Currency',
      'FX Rate',
      'Amount (AED)',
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
      formatFxRate(tx.exchangeRate || 1),
      formatAmount(
        Number(tx.convertedAmount) > 0 ? tx.convertedAmount : tx.amount,
      ),
      tx.debitAccount.name,
      formatAmount(tx.debitRate),
      formatAmount(tx.debitCommission),
      tx.creditAccount.name,
      formatAmount(tx.creditRate),
      formatAmount(tx.creditCommission),
      tx.remarks ?? '',
      tx.status,
    ]);
    downloadCsv(sanitizeFileName(`transactions-${activeDate}.csv`), [
      ...metaRows,
      header,
      ...rows,
    ]);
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
      <div className="space-y-4 print:space-y-0">
        <div className="flex items-center justify-between print:hidden">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-semibold text-neutral-900">
              Transactions
            </h2>
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">
              {todayDate ? `Today (${formatDisplayDate(todayDate)})` : 'Today'}
            </span>
          </div>
          {editingId && (
            <span className="rounded-full bg-neutral-900 px-3 py-1 text-xs font-medium text-white">
              Editing entry
            </span>
          )}
        </div>

        {/* Single-Line Transaction Entry Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm print:hidden"
        >
          {error && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-1 xl:flex-nowrap">
            <div className="w-[104px] shrink-0">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Date
              </label>
              <DatePicker compact value={date} onChange={setDate} required />
            </div>

            <div className="min-w-[72px] flex-1">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Token
              </label>
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Token / ID"
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="w-[82px] shrink-0">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Amount
              </label>
              <input
                ref={amountInputRef}
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={handleAmountChange}
                placeholder="100.000"
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="w-[62px] shrink-0">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Curr
              </label>
              <Select
                compact
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-[48px] shrink-0">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                FX
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={currency === BASE_CURRENCY}
                value={exchangeRate}
                onChange={(e) => handleExchangeRateChange(e.target.value)}
                placeholder="1"
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 disabled:bg-neutral-50 disabled:text-neutral-500"
              />
            </div>

            <div className="min-w-[88px] flex-1">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Debit
              </label>
              <Select
                compact
                required
                value={debitAccountId}
                onChange={(e) => setDebitAccountId(e.target.value)}
              >
                <option value="">Select...</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-[56px] shrink-0">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                D.Rate
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={debitRate}
                onChange={(e) => handleDebitRateChange(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="w-[86px] shrink-0">
              <label className="mb-1 block whitespace-nowrap text-xs font-medium text-neutral-700">
                D.Commission
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={debitCommission}
                onChange={(e) => handleDebitCommissionChange(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] font-medium text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="min-w-[88px] flex-1">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Credit
              </label>
              <Select
                compact
                required
                value={creditAccountId}
                onChange={(e) => setCreditAccountId(e.target.value)}
              >
                <option value="">Select...</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-[56px] shrink-0">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                C.Rate
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={creditRate}
                onChange={(e) => handleCreditRateChange(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="w-[86px] shrink-0">
              <label className="mb-1 block whitespace-nowrap text-xs font-medium text-neutral-700">
                C.Commission
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={creditCommission}
                onChange={(e) => handleCreditCommissionChange(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] font-medium text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            <div className="min-w-[70px] flex-1">
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Remarks
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Remarks"
                className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-[13px] text-neutral-900 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
              />
            </div>

            {/* 1st icon: Add/Update Entry, 2nd icon: Reset/Cancel */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="submit"
                disabled={submitting}
                title={editingId ? 'Update Entry' : 'Add Entry'}
                aria-label={editingId ? 'Update Entry' : 'Add Entry'}
                className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-lg bg-neutral-900 text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <svg
                    className="h-3.5 w-3.5 animate-spin"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="3"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                    />
                  </svg>
                ) : editingId ? (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                  >
                    <path
                      fillRule="evenodd"
                      d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                  >
                    <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                onClick={() => resetForm()}
                title={editingId ? 'Cancel Edit' : 'Reset'}
                aria-label={editingId ? 'Cancel Edit' : 'Reset'}
                className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-lg border border-neutral-300 text-neutral-700 transition hover:bg-neutral-100 hover:text-neutral-900"
              >
                {editingId ? (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                  >
                    <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                  >
                    <path
                      fillRule="evenodd"
                      d="M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h2.433a.75.75 0 000-1.5H3.989a.75.75 0 00-.75.75v4.242a.75.75 0 001.5 0v-2.43l.31.31a7 7 0 0011.712-3.138.75.75 0 00-1.449-.39zm1.23-3.723a.75.75 0 00.219-.53V2.929a.75.75 0 00-1.5 0V5.36l-.31-.31A7 7 0 003.239 8.188a.75.75 0 101.448.389A5.5 5.5 0 0113.89 6.11l.311.31h-2.432a.75.75 0 000 1.5h4.243a.75.75 0 00.53-.219z"
                      clipRule="evenodd"
                    />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {currency !== BASE_CURRENCY && amount && (
            <div className="mt-2 text-[11px] font-medium text-neutral-600">
              AED Equivalent:{' '}
              <span className="font-semibold text-neutral-900">
                {formatAmount(
                  getEffectiveBaseAmount(amount, currency, exchangeRate),
                )}{' '}
                AED
              </span>
            </div>
          )}
        </form>

        {/* Entries List Card */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <PrintReportHeader
            title="Transactions Report"
            companyName={companyName}
            meta={[
              {
                label: 'Date',
                value: todayDate ? formatDisplayDate(todayDate) : '',
              },
              {
                label: 'Status',
                value:
                  statusFilter === 'ALL'
                    ? 'All (excl. Deleted)'
                    : statusFilter,
              },
              ...(search.trim()
                ? [{ label: 'Search', value: search.trim() }]
                : []),
              { label: 'Records', value: String(transactions.length) },
            ]}
          />

          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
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
              <button
                type="button"
                onClick={() => window.print()}
                disabled={transactions.length === 0}
                className="cursor-pointer rounded-lg bg-neutral-700 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                PDF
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

          <div className="overflow-x-auto lg:overflow-x-visible print:overflow-visible">
            <table className="w-full min-w-[920px] table-fixed border-collapse text-left text-[13px] lg:min-w-0 print:min-w-0 print:text-[10px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-600 print:text-[10px]">
                  <th className="w-[7.5%] px-2 py-2.5">Date</th>
                  <th className="w-[8.5%] px-2 py-2.5">Token</th>
                  <th className="w-[8%] px-2 py-2.5 text-right">
                    Amt (AED)
                  </th>
                  <th className="w-[9.5%] px-2 py-2.5">Debit</th>
                  <th className="w-[5%] px-2 py-2.5 text-right">Rate</th>
                  <th className="w-[7.5%] px-2 py-2.5 text-right">
                    Commission
                  </th>
                  <th className="w-[9.5%] px-2 py-2.5">Credit</th>
                  <th className="w-[5%] px-2 py-2.5 text-right">Rate</th>
                  <th className="w-[7.5%] px-2 py-2.5 text-right">
                    Commission
                  </th>
                  <th className="w-[8%] px-2 py-2.5">Remarks</th>
                  <th className="w-[4.5%] px-2 py-2.5">Curr</th>
                  <th className="w-[4%] px-2 py-2.5 text-right">FX</th>
                  <th className="w-[7%] px-2 py-2.5">Status</th>
                  <th className="w-[5.5%] px-2 py-2.5 text-right print:hidden">Actions</th>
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
                      No transactions found for today.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr
                      key={tx.id}
                      className={`hover:bg-neutral-50/80 ${animatedTxId === tx.id ? 'animate-row-enter' : ''
                        }`}
                    >
                      <td className="whitespace-nowrap px-2 py-2.5 font-medium text-neutral-900">
                        {formatDisplayDate(tx.date)}
                      </td>
                      <td
                        title={tx.token}
                        className="truncate px-2 py-2.5 font-mono text-xs text-neutral-800 print:whitespace-normal print:break-words"
                      >
                        {tx.token}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-medium text-neutral-900">
                        {formatAmount(
                          Number(tx.convertedAmount) > 0
                            ? tx.convertedAmount
                            : tx.amount,
                        )}
                      </td>
                      <td
                        title={tx.debitAccount.name}
                        className="truncate px-2 py-2.5 font-medium text-neutral-800 print:whitespace-normal print:break-words"
                      >
                        {tx.debitAccount.name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-neutral-600">
                        {formatAmount(tx.debitRate)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-neutral-700">
                        {formatAmount(tx.debitCommission)}
                      </td>
                      <td
                        title={tx.creditAccount.name}
                        className="truncate px-2 py-2.5 font-medium text-neutral-800 print:whitespace-normal print:break-words"
                      >
                        {tx.creditAccount.name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-neutral-600">
                        {formatAmount(tx.creditRate)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-neutral-700">
                        {formatAmount(tx.creditCommission)}
                      </td>
                      <td
                        title={tx.remarks ?? ''}
                        className="truncate px-2 py-2.5 text-neutral-600 print:whitespace-normal print:break-words"
                      >
                        {tx.remarks ?? ''}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-xs font-semibold text-neutral-700">
                        {tx.currency || BASE_CURRENCY}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-neutral-600">
                        {formatFxRate(tx.exchangeRate || 1)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {tx.status === 'PENDING' ? (
                          <button
                            type="button"
                            title="Click to approve"
                            onClick={() =>
                              void handleStatusChange(tx.id, 'APPROVED')
                            }
                            className="inline-block cursor-pointer rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 transition hover:bg-emerald-100 hover:text-emerald-800"
                          >
                            PENDING
                          </button>
                        ) : (
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${tx.status === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-red-100 text-red-700'
                              }`}
                          >
                            {tx.status}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right print:hidden">
                        {tx.status === 'DELETED' ? (
                          <button
                            type="button"
                            title="Restore entry"
                            onClick={() =>
                              void handleStatusChange(tx.id, 'PENDING')
                            }
                            className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-neutral-300 px-1.5 py-0.5 text-xs font-medium text-neutral-800 transition hover:bg-neutral-100"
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
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Edit entry"
                              aria-label={`Edit ${tx.token}`}
                              onClick={() => startEdit(tx)}
                              className="cursor-pointer rounded p-1 text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900"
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
                              aria-label={`Delete ${tx.token}`}
                              onClick={() =>
                                void handleStatusChange(tx.id, 'DELETED')
                              }
                              className="cursor-pointer rounded p-1 text-red-600 transition hover:bg-red-50 hover:text-red-700"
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
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        title="Delete Transaction"
        message="Are you sure you want to move this transaction to Deleted?"
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTargetId(null)}
      />
    </AppShell>
  );
}
