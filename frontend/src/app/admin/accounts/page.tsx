'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DatePicker } from '@/components/DatePicker';
import { Loader } from '@/components/Loader';
import { PrintReportHeader } from '@/components/PrintReportHeader';
import { Select } from '@/components/Select';
import { useAuthSession } from '@/hooks/useAuthSession';
import { fetchWithCache, getCached, invalidateCache, setCached } from '@/lib/cache';
import { resolveCompanyName } from '@/lib/export';
import {
  AccountOption,
  apiFetch,
  formatAmount,
  formatDotNumberFromValue,
  formatDotNumberInput,
  formatSignedDotNumberFromValue,
  formatSignedDotNumberInput,
  parseNumericInput,
} from '@/lib/api';

const GROUP_OPTIONS = [
  'Cash Accounts',
  'Bank Accounts',
  'Party Accounts',
  'Brokerage',
  'Capital',
  'Income',
  'Expenses',
];

function todayInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function AdminAccountsPage() {
  const { user, activeCompanyId, setActiveCompanyId } = useAuthSession({
    requireAdmin: true,
  });

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountOption | null>(
    null,
  );
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [alias, setAlias] = useState('');
  const [openingDate, setOpeningDate] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingBalanceType, setOpeningBalanceType] = useState<'DR' | 'CR'>(
    'DR',
  );
  const [groupName, setGroupName] = useState('Cash Accounts');
  const [commission, setCommission] = useState('0');
  const [notes, setNotes] = useState('');
  const [isOwnAccount, setIsOwnAccount] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AccountOption | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [animatedAccountId, setAnimatedAccountId] = useState<string | null>(
    null,
  );

  const isBrokerageSelection =
    groupName.toLowerCase() === 'brokerage' ||
    name.toLowerCase().replace(/\s+/g, '') === 'brokragea/c' ||
    name.toLowerCase().replace(/\s+/g, '') === 'brokeragea/c';

  const existingOwnAccount = accounts.find(
    (acc) => acc.isOwnAccount && acc.id !== editingAccount?.id,
  );

  const loadAccounts = useCallback(
    async (
      companyId: string,
      searchTerm: string,
      options?: { force?: boolean; silent?: boolean },
    ) => {
      if (!companyId) return;
      const force = options?.force ?? false;
      const silent = options?.silent ?? false;
      const trimmed = searchTerm.trim();
      const cacheKey = `accounts:${companyId}:${trimmed}`;
      if (force) {
        invalidateCache(`accounts:${companyId}`);
      }
      if (!silent && !getCached(cacheKey, 120_000)) {
        setLoading(true);
      }
      try {
        const params = new URLSearchParams({ companyId });
        if (trimmed) params.set('search', trimmed);
        const data = await fetchWithCache(
          cacheKey,
          () => apiFetch<AccountOption[]>(`/accounts?${params.toString()}`),
          120_000,
        );
        setAccounts(data);
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : 'Failed to load accounts',
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeCompanyId) return;
    const trimmed = search.trim();
    const cacheKey = `accounts:${activeCompanyId}:${trimmed}`;
    const cached = getCached<AccountOption[]>(cacheKey, 120_000);
    if (cached) {
      Promise.resolve().then(() => setAccounts(cached));
      return;
    }
    if (!trimmed) {
      Promise.resolve().then(() => {
        void loadAccounts(activeCompanyId, search);
      });
      return;
    }
    const timer = setTimeout(() => {
      void loadAccounts(activeCompanyId, search);
    }, 150);
    return () => clearTimeout(timer);
  }, [activeCompanyId, search, loadAccounts]);

  const openAddModal = async () => {
    setError(null);
    setEditingAccount(null);
    setCode('');
    setName('');
    setAlias('');
    setOpeningDate(todayInputValue());
    setOpeningBalance('0.000');
    setOpeningBalanceType('DR');
    setGroupName('Cash Accounts');
    setCommission('0.000');
    setNotes('');
    setIsOwnAccount(false);
    setModalOpen(true);

    try {
      const res = await apiFetch<{ nextCode: string }>(
        `/accounts/next-code?companyId=${encodeURIComponent(activeCompanyId)}`,
      );
      setCode(res.nextCode);
    } catch {
      // ignore auto-code error
    }
  };

  const openEditModal = (acc: AccountOption) => {
    setError(null);
    setEditingAccount(acc);
    setCode(acc.code);
    setName(acc.name);
    setAlias(acc.alias ?? '');
    setOpeningDate(
      acc.openingDate ? acc.openingDate.slice(0, 10) : todayInputValue(),
    );
    setOpeningBalance(
      acc.openingBalance
        ? formatDotNumberFromValue(acc.openingBalance)
        : '0.000',
    );
    setOpeningBalanceType(acc.openingBalanceType ?? 'DR');
    setGroupName(acc.groupName);
    setCommission(
      acc.commission ? formatSignedDotNumberFromValue(acc.commission) : '0.000',
    );
    setNotes(acc.notes ?? '');
    setIsOwnAccount(Boolean(acc.isOwnAccount));
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    const parsedOpeningBalance = parseNumericInput(openingBalance) || 0;
    const parsedCommission = parseNumericInput(commission) || 0;

    try {
      const trimmed = search.trim();
      const currentCacheKey = `accounts:${activeCompanyId}:${trimmed}`;
      let savedAcc: AccountOption;

      if (editingAccount) {
        savedAcc = await apiFetch<AccountOption>(
          `/accounts/${editingAccount.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              code,
              name,
              alias,
              openingDate: openingDate
                ? new Date(`${openingDate}T00:00:00`).toISOString()
                : undefined,
              openingBalance: parsedOpeningBalance,
              openingBalanceType,
              groupName,
              commission: parsedCommission,
              notes,
              isOwnAccount: isBrokerageSelection ? false : isOwnAccount,
            }),
          },
        );
        invalidateCache(`accounts:${activeCompanyId}`);
        setAccounts((prev) => {
          const next = prev
            .map((a) => (a.id === savedAcc.id ? savedAcc : a))
            .sort((a, b) => a.name.localeCompare(b.name));
          setCached(currentCacheKey, next);
          return next;
        });
      } else {
        savedAcc = await apiFetch<AccountOption>('/accounts', {
          method: 'POST',
          body: JSON.stringify({
            companyId: activeCompanyId,
            code,
            name,
            alias,
            openingDate: openingDate
              ? new Date(`${openingDate}T00:00:00`).toISOString()
              : undefined,
            openingBalance: parsedOpeningBalance,
            openingBalanceType,
            groupName,
            commission: parsedCommission,
            notes,
            isOwnAccount: isBrokerageSelection ? false : isOwnAccount,
          }),
        });
        invalidateCache(`accounts:${activeCompanyId}`);
        setAccounts((prev) => {
          const next = [savedAcc, ...prev].sort((a, b) =>
            a.name.localeCompare(b.name),
          );
          setCached(currentCacheKey, next);
          return next;
        });
      }
      invalidateCache(`ledger:${activeCompanyId}`);
      invalidateCache(`stocks:${activeCompanyId}`);
      setAnimatedAccountId(savedAcc.id);
      setTimeout(() => {
        setAnimatedAccountId((prev) => (prev === savedAcc.id ? null : prev));
      }, 1400);
      setModalOpen(false);
      void loadAccounts(activeCompanyId, search, { silent: true, force: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save account');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/accounts/${deleteTarget.id}`, { method: 'DELETE' });
      const trimmed = search.trim();
      const currentCacheKey = `accounts:${activeCompanyId}:${trimmed}`;
      invalidateCache(`accounts:${activeCompanyId}`);
      invalidateCache(`ledger:${activeCompanyId}`);
      invalidateCache(`stocks:${activeCompanyId}`);
      setAccounts((prev) => {
        const next = prev.filter((a) => a.id !== deleteTarget.id);
        setCached(currentCacheKey, next);
        return next;
      });
      setDeleteTarget(null);
      void loadAccounts(activeCompanyId, search, { silent: true, force: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete account',
      );
    } finally {
      setDeleting(false);
    }
  };

  if (!user) return null;

  const companyName = resolveCompanyName(user, activeCompanyId);

  return (
    <AppShell
      user={user}
      activeCompanyId={activeCompanyId}
      onCompanyChange={(companyId) => setActiveCompanyId(companyId)}
    >
      <div className="space-y-5 print:space-y-0">
        <div className="flex items-center justify-between print:hidden">
          <h2 className="text-xl font-semibold text-neutral-900">Accounts</h2>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <PrintReportHeader
            title="Accounts"
            companyName={companyName}
            meta={[{ label: 'Total Accounts', value: String(accounts.length) }]}
          />

          {error && !modalOpen && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 print:hidden">
              {error}
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`${accounts.length} records...`}
              className="w-64 rounded-full border border-neutral-300 px-4 py-1.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void openAddModal()}
              className="cursor-pointer rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              + Add New Accounts
            </button>
          </div>

          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full table-fixed border-collapse border border-neutral-200 text-left text-sm print:text-[11px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-700">
                  <th className="w-24 border-r border-neutral-200 px-3 py-2.5">
                    Code
                  </th>
                  <th className="w-48 border-r border-neutral-200 px-3 py-2.5">
                    Account Name
                  </th>
                  <th className="w-36 border-r border-neutral-200 px-3 py-2.5">
                    Group Name
                  </th>
                  <th className="w-36 border-r border-neutral-200 px-3 py-2.5 text-right">
                    Opening Balance
                  </th>
                  <th className="w-28 border-r border-neutral-200 px-3 py-2.5 text-right">
                    Commission
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Notes
                  </th>
                  <th className="w-24 px-3 py-2.5 text-right print:hidden">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center">
                      <Loader compact message="Loading accounts..." />
                    </td>
                  </tr>
                ) : accounts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-8 text-center text-sm text-neutral-500"
                    >
                      No accounts found.
                    </td>
                  </tr>
                ) : (
                  accounts.map((acc) => (
                    <tr
                      key={acc.id}
                      className={`hover:bg-neutral-50/80 ${
                        animatedAccountId === acc.id ? 'animate-row-enter' : ''
                      }`}
                    >
                      <td className="truncate border-r border-neutral-200 px-3 py-2 font-mono text-xs text-neutral-800">
                        {acc.code}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 font-medium text-neutral-900">
                        <div className="flex items-center gap-2">
                          <span className="truncate">{acc.name}</span>
                          {acc.isOwnAccount && (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              Own Account
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="truncate border-r border-neutral-200 px-3 py-2 text-neutral-700">
                        {acc.groupName}
                      </td>
                      <td className="whitespace-nowrap border-r border-neutral-200 px-3 py-2 text-right font-medium text-neutral-800">
                        {formatAmount(acc.openingBalance ?? 0)}{' '}
                        {acc.openingBalanceType === 'CR' ? 'Cr' : 'Dr'}
                      </td>
                      <td className="whitespace-nowrap border-r border-neutral-200 px-3 py-2 text-right text-neutral-800">
                        {formatAmount(acc.commission ?? 0)}
                      </td>
                      <td
                        title={acc.notes ?? ''}
                        className="truncate border-r border-neutral-200 px-3 py-2 text-neutral-600"
                      >
                        {acc.notes ?? ''}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right print:hidden">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Edit account"
                            aria-label={`Edit ${acc.name}`}
                            onClick={() => openEditModal(acc)}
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
                            title="Delete account"
                            aria-label={`Delete ${acc.name}`}
                            onClick={() => setDeleteTarget(acc)}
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
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Add / Edit Account Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-3xl rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between border-b border-neutral-200 pb-3">
              <h3 className="text-lg font-semibold text-neutral-900">
                {editingAccount ? 'Edit Account' : 'Add Account'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="cursor-pointer rounded-md px-2 py-1 text-sm font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              >
                ✕
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Account Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Account Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter Account Name"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Alias
                  </label>
                  <input
                    type="text"
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder="Enter Alias"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Opening Date <span className="text-red-500">*</span>
                  </label>
                  <DatePicker
                    value={openingDate}
                    onChange={setOpeningDate}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Opening Balance <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={openingBalance}
                    onChange={(e) =>
                      setOpeningBalance(formatDotNumberInput(e.target.value))
                    }
                    placeholder="Enter Opening Balance"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Type <span className="text-red-500">*</span>
                  </label>
                  <Select
                    value={openingBalanceType}
                    onChange={(e) =>
                      setOpeningBalanceType(e.target.value as 'DR' | 'CR')
                    }
                  >
                    <option value="DR">Dr</option>
                    <option value="CR">Cr</option>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Group Name <span className="text-red-500">*</span>
                  </label>
                  <Select
                    value={groupName}
                    onChange={(e) => {
                      const nextGroup = e.target.value;
                      setGroupName(nextGroup);
                      if (nextGroup.toLowerCase() === 'brokerage') {
                        setIsOwnAccount(false);
                      }
                    }}
                  >
                    {GROUP_OPTIONS.map((grp) => (
                      <option key={grp} value={grp}>
                        {grp}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-700">
                    Commission <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={commission}
                    onChange={(e) =>
                      setCommission(formatSignedDotNumberInput(e.target.value))
                    }
                    placeholder="Enter commission"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200 bg-neutral-50/70 px-3.5 py-2.5">
                <label
                  className={`flex items-start gap-2.5 ${isBrokerageSelection ||
                      (Boolean(existingOwnAccount) && !isOwnAccount)
                      ? 'cursor-not-allowed opacity-60'
                      : 'cursor-pointer'
                    }`}
                >
                  <input
                    type="checkbox"
                    checked={isOwnAccount}
                    disabled={
                      isBrokerageSelection ||
                      (Boolean(existingOwnAccount) && !isOwnAccount)
                    }
                    onChange={(e) => setIsOwnAccount(e.target.checked)}
                    className="mt-0.5 h-4 w-4 cursor-pointer accent-neutral-900 disabled:cursor-not-allowed"
                  />
                  <div>
                    <span className="block text-sm font-medium text-neutral-900">
                      Own Account
                    </span>
                    <span className="block text-xs text-neutral-500">
                      {isBrokerageSelection
                        ? 'Brokerage account cannot be marked as Own Account.'
                        : existingOwnAccount
                          ? `Already assigned to "${existingOwnAccount.name}" (${existingOwnAccount.code}). Uncheck it there first to reassign.`
                          : ''}
                    </span>
                  </div>
                </label>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Enter Notes..."
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cursor-pointer rounded-lg bg-neutral-900 px-5 py-2 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Account"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.name}"?`
            : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
