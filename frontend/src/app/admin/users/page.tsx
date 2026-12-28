'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Loader } from '@/components/Loader';
import { PrintReportHeader } from '@/components/PrintReportHeader';
import { Select } from '@/components/Select';
import { useAuthSession } from '@/hooks/useAuthSession';
import { fetchWithCache, getCached, invalidateCache } from '@/lib/cache';
import {
  apiFetch,
  AuthUser,
  Company,
  getAuthToken,
  ManagedUser,
  saveAuthSession,
} from '@/lib/api';

export default function AdminUsersPage() {
  const { user, activeCompanyId, setActiveCompanyId } = useAuthSession({
    requireAdmin: true,
  });

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User Modal state
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<'USER' | 'ADMIN'>('USER');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [transactionPassword, setTransactionPassword] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);

  // Company Modal state
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [savingCompany, setSavingCompany] = useState(false);

  const loadCompanies = useCallback(async (force = false) => {
    try {
      const cacheKey = 'companies:all';
      if (force) invalidateCache('companies:');
      const data = await fetchWithCache(
        cacheKey,
        () => apiFetch<Company[]>('/companies'),
        120_000,
      );
      setCompanies(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load companies');
    }
  }, []);

  const loadUsers = useCallback(async (searchTerm: string, force = false) => {
    const trimmed = searchTerm.trim();
    const cacheKey = `users:${trimmed}`;
    if (force) invalidateCache('users:');
    if (!getCached(cacheKey, 60_000)) {
      setLoading(true);
    }
    try {
      const params = new URLSearchParams();
      if (trimmed) params.set('search', trimmed);
      const query = params.toString();
      const data = await fetchWithCache(
        cacheKey,
        () => apiFetch<ManagedUser[]>(`/users${query ? `?${query}` : ''}`),
        60_000,
      );
      setUsers(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      void loadCompanies();
    });
    return () => {
      active = false;
    };
  }, [user, loadCompanies]);

  useEffect(() => {
    if (!user) return;
    const trimmed = search.trim();
    const cacheKey = `users:${trimmed}`;
    const cached = getCached<ManagedUser[]>(cacheKey, 60_000);
    if (cached) {
      Promise.resolve().then(() => setUsers(cached));
      return;
    }
    if (!trimmed) {
      Promise.resolve().then(() => {
        void loadUsers(search);
      });
      return;
    }
    const timer = setTimeout(() => {
      void loadUsers(search);
    }, 150);
    return () => clearTimeout(timer);
  }, [user, search, loadUsers]);

  const openAddUserModal = () => {
    setError(null);
    setEditingUser(null);
    setSelectedCompanyIds(activeCompanyId ? [activeCompanyId] : []);
    setUsername('');
    setRole('USER');
    setEmail('');
    setPassword('');
    setTransactionPassword('');
    setIsActive(true);
    setUserModalOpen(true);
  };

  const openEditUserModal = (target: ManagedUser) => {
    setError(null);
    setEditingUser(target);
    setSelectedCompanyIds(target.companies.map((c) => c.id));
    setUsername(target.username);
    setRole(target.role);
    setEmail(target.email);
    setPassword('');
    setTransactionPassword('');
    setIsActive(target.isActive);
    setUserModalOpen(true);
  };

  const toggleCompanySelection = (companyId: string) => {
    setSelectedCompanyIds((prev) =>
      prev.includes(companyId)
        ? prev.filter((id) => id !== companyId)
        : [...prev, companyId],
    );
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (selectedCompanyIds.length === 0) {
      setError('Please select at least one company.');
      return;
    }

    setSavingUser(true);
    try {
      if (editingUser) {
        await apiFetch(`/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            companyIds: selectedCompanyIds,
            username,
            role,
            email,
            isActive,
            ...(password ? { password } : {}),
            ...(transactionPassword ? { transactionPassword } : {}),
          }),
        });
      } else {
        await apiFetch('/users', {
          method: 'POST',
          body: JSON.stringify({
            companyIds: selectedCompanyIds,
            username,
            role,
            email,
            password,
            transactionPassword,
            isActive,
          }),
        });
      }
      invalidateCache('users:');
      invalidateCache('companies:');
      setUserModalOpen(false);
      await loadUsers(search, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save user');
    } finally {
      setSavingUser(false);
    }
  };

  const handleCreateCompany = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingCompany(true);
    try {
      const created = await apiFetch<Company>('/companies', {
        method: 'POST',
        body: JSON.stringify({ name: newCompanyName }),
      });
      setNewCompanyName('');
      setCompanyModalOpen(false);
      invalidateCache('companies:');
      await loadCompanies(true);

      // Refresh current admin's companies in session so it appears in header switcher
      const token = getAuthToken();
      if (token && user) {
        const updatedProfile = await apiFetch<AuthUser>('/auth/me');
        saveAuthSession(token, updatedProfile);
        if (!activeCompanyId) setActiveCompanyId(created.id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create company',
      );
    } finally {
      setSavingCompany(false);
    }
  };

  if (!user) return null;

  return (
    <AppShell
      user={user}
      activeCompanyId={activeCompanyId}
      onCompanyChange={(companyId) => setActiveCompanyId(companyId)}
    >
      <div className="space-y-5 print:space-y-0">
        <div className="flex items-center justify-between print:hidden">
          <h2 className="text-xl font-semibold text-neutral-900">Users</h2>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <PrintReportHeader
            title="Users"
            meta={[{ label: 'Total Users', value: String(users.length) }]}
          />

          {error && !userModalOpen && !companyModalOpen && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 print:hidden">
              {error}
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`${users.length} records...`}
              className="w-64 rounded-full border border-neutral-300 px-4 py-1.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setCompanyModalOpen(true);
                }}
                className="cursor-pointer rounded-lg border border-neutral-300 px-3.5 py-2 text-sm font-semibold text-neutral-800 transition hover:bg-neutral-50"
              >
                + Add Company
              </button>
              <button
                type="button"
                onClick={openAddUserModal}
                className="cursor-pointer rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-neutral-800"
              >
                + Add New User
              </button>
            </div>
          </div>

          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full table-fixed border-collapse border border-neutral-200 text-left text-sm print:text-[11px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-700">
                  <th className="w-40 border-r border-neutral-200 px-3 py-2.5">
                    User Name
                  </th>
                  <th className="w-24 border-r border-neutral-200 px-3 py-2.5">
                    Role
                  </th>
                  <th className="border-r border-neutral-200 px-3 py-2.5">
                    Companies
                  </th>
                  <th className="w-56 border-r border-neutral-200 px-3 py-2.5">
                    Email
                  </th>
                  <th className="w-24 border-r border-neutral-200 px-3 py-2.5">
                    Status
                  </th>
                  <th className="w-16 px-2 py-2.5 text-center print:hidden">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center">
                      <Loader compact message="Loading users..." />
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-8 text-center text-sm text-neutral-500"
                    >
                      No users found.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-neutral-50/80">
                      <td className="truncate border-r border-neutral-200 px-3 py-2 font-medium text-neutral-900">
                        {u.username}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2 text-neutral-700">
                        {u.role === 'ADMIN' ? 'Admin' : 'User'}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {u.companies.map((c) => (
                            <span
                              key={c.id}
                              className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-800"
                            >
                              {c.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td
                        title={u.email}
                        className="truncate border-r border-neutral-200 px-3 py-2 text-neutral-700"
                      >
                        {u.email}
                      </td>
                      <td className="border-r border-neutral-200 px-3 py-2">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
                            u.isActive
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {u.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-center print:hidden">
                        <button
                          type="button"
                          title="Edit user"
                          aria-label={`Edit ${u.username}`}
                          onClick={() => openEditUserModal(u)}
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
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between border-b border-neutral-200 pb-3">
              <h3 className="text-lg font-semibold text-neutral-900">
                {editingUser ? 'Edit User' : 'Add User'}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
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

            <form onSubmit={handleSaveUser} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                  Company <span className="text-red-500">*</span>
                </label>
                <div className="flex flex-wrap gap-2 rounded-lg border border-neutral-300 p-2.5">
                  {companies.map((c) => {
                    const checked = selectedCompanyIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                          checked
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompanySelection(c.id)}
                          className="sr-only"
                        />
                        {c.name}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  User Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter User Name"
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  User Role <span className="text-red-500">*</span>
                </label>
                <Select
                  value={role}
                  onChange={(e) =>
                    setRole(e.target.value as 'USER' | 'ADMIN')
                  }
                >
                  <option value="USER">User</option>
                  <option value="ADMIN">Admin</option>
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Email <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter Email"
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Password{' '}
                  {!editingUser && <span className="text-red-500">*</span>}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    editingUser
                      ? 'Leave blank to keep current password'
                      : 'Enter Password'
                  }
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Transaction Password{' '}
                  {!editingUser && <span className="text-red-500">*</span>}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  value={transactionPassword}
                  onChange={(e) => setTransactionPassword(e.target.value)}
                  placeholder={
                    editingUser
                      ? 'Leave blank to keep current transaction password'
                      : 'Enter Transaction Password'
                  }
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-neutral-900"
                />
                IsActive
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="cursor-pointer rounded-lg bg-neutral-900 px-5 py-2 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60"
                >
                  {savingUser ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Company Modal */}
      {companyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-neutral-200 pb-3">
              <h3 className="text-lg font-semibold text-neutral-900">
                Add Company
              </h3>
              <button
                type="button"
                onClick={() => setCompanyModalOpen(false)}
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

            <form onSubmit={handleCreateCompany} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Company Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  placeholder="Enter Company Name"
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCompanyModalOpen(false)}
                  className="cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCompany}
                  className="cursor-pointer rounded-lg bg-neutral-900 px-5 py-2 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60"
                >
                  {savingCompany ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
