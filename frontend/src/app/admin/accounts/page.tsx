'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { Select } from '@/components/Select';
import {
  AccountOption,
  apiFetch,
  AuthUser,
  formatAmount,
  formatIndianNumberInput,
  getAuthToken,
  getStoredCompanyId,
  getStoredUser,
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
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeCompanyId, setActiveCompanyId] = useState('');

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
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const authToken = getAuthToken();
    const storedUser = getStoredUser();
    if (!authToken || !storedUser) {
      router.replace('/login');
      return;
    }
    if (storedUser.role !== 'ADMIN') {
      router.replace('/transactions');
      return;
    }
    setUser(storedUser);
    const storedCompany = getStoredCompanyId();
    const fallbackCompany = storedUser.companies[0]?.id ?? '';
    setActiveCompanyId(
      storedUser.companies.some((c) => c.id === storedCompany)
        ? (storedCompany as string)
        : fallbackCompany,
    );
  }, [router]);

  const loadAccounts = useCallback(
    async (companyId: string, searchTerm: string) => {
      if (!companyId) return;
      setLoading(true);
      try {
        const params = new URLSearchParams({ companyId });
        if (searchTerm.trim()) params.set('search', searchTerm.trim());
        const data = await apiFetch<AccountOption[]>(
          `/accounts?${params.toString()}`,
        );
        setAccounts(data);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load accounts',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeCompanyId) return;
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
    setOpeningBalance('0');
    setOpeningBalanceType('DR');
    setGroupName('Cash Accounts');
    setCommission('0');
    setNotes('');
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
        ? formatIndianNumberInput(String(acc.openingBalance))
        : '0',
    );
    setOpeningBalanceType(acc.openingBalanceType ?? 'DR');
    setGroupName(acc.groupName);
    setCommission(acc.commission ?? '0');
    setNotes(acc.notes ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    const parsedOpeningBalance = parseNumericInput(openingBalance) || 0;
    const parsedCommission = parseFloat(commission) || 0;

    try {
      if (editingAccount) {
        await apiFetch(`/accounts/${editingAccount.id}`, {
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
          }),
        });
      } else {
        await apiFetch('/accounts', {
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
          }),
        });
      }
      setModalOpen(false);
      await loadAccounts(activeCompanyId, search);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save account');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (acc: AccountOption) => {
    if (!confirm(`Delete account "${acc.name}"?`)) return;
    try {
      await apiFetch(`/accounts/${acc.id}`, { method: 'DELETE' });
      await loadAccounts(activeCompanyId, search);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete account',
      );
    }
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
          <h2 className="text-xl font-semibold text-neutral-900">Accounts</h2>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          {error && !modalOpen && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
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

          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse border border-neutral-200 text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-700">
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Account Code
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Account Name
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Group Name
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Opening Balance
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Commission
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Notes
                  </th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {loading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-8 text-center text-sm text-neutral-500"
                    >
                      Loading accounts...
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
                    <tr key={acc.id} className="hover:bg-neutral-50/80">
                      <td className="border-r border-neutral-200 px-3 py-2 font-mono text-xs text-neutral-800">
                        {acc.code}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 font-medium text-neutral-900">
                        {acc.name}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 text-neutral-700">
                        {acc.groupName}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 text-neutral-800">
                        {formatAmount(acc.openingBalance ?? 0)}{' '}
                        {acc.openingBalanceType === 'CR' ? 'Cr' : 'Dr'}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 text-neutral-800">
                        {formatAmount(acc.commission ?? 0)}
                      </td>
                      <td className="max-w-[200px] truncate border-r border-neutral-200 px-3 py-2 text-neutral-600">
                        {acc.notes ?? ''}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-xs">
                        <button
                          type="button"
                          onClick={() => openEditModal(acc)}
                          className="mr-3 cursor-pointer font-medium text-neutral-800 hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(acc)}
                          className="cursor-pointer font-medium text-red-600 hover:underline"
                        >
                          Delete
                        </button>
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
                  <input
                    type="date"
                    required
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    className="w-full cursor-pointer rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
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
                      setOpeningBalance(formatIndianNumberInput(e.target.value))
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
                    onChange={(e) => setGroupName(e.target.value)}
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
                    type="number"
                    step="any"
                    required
                    value={commission}
                    onChange={(e) => setCommission(e.target.value)}
                    placeholder="Enter commission"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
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
    </AppShell>
  );
}
