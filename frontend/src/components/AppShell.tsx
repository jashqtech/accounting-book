'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import {
  apiFetch,
  AuthUser,
  clearAuthSession,
  setStoredCompanyId,
} from '@/lib/api';
import { fetchWithCache, invalidateCache } from '@/lib/cache';
import { Select } from '@/components/Select';

interface AppShellProps {
  user: AuthUser;
  activeCompanyId: string;
  onCompanyChange: (companyId: string) => void;
  children: ReactNode;
}

export function AppShell({
  user,
  activeCompanyId,
  onCompanyChange,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [companies, setCompanies] = useState(user.companies);

  useEffect(() => {
    let active = true;
    fetchWithCache(
      `companies:${user.id}`,
      () => apiFetch<Array<{ id: string; name: string }>>('/companies'),
      5 * 60_000,
    )
      .then((list) => {
        if (!active) return;
        setCompanies(list);
        if (list.length > 0 && !list.some((c) => c.id === activeCompanyId)) {
          setStoredCompanyId(list[0].id);
          onCompanyChange(list[0].id);
        }
      })
      .catch(() => {
        // Fallback to stored user.companies on network error
      });
    return () => {
      active = false;
    };
  }, [user.id, activeCompanyId, onCompanyChange]);

  const handleLogout = () => {
    invalidateCache();
    clearAuthSession();
    router.push('/login');
  };

  const handleSelectCompany = (companyId: string) => {
    setStoredCompanyId(companyId);
    onCompanyChange(companyId);
  };

  const navItems = [
    { label: 'Transactions', href: '/transactions', ready: true },
    { label: 'Stocks', href: '/stocks', ready: true },
    { label: 'Ledger Report', href: '/reports/ledger', ready: true },
    ...(user.role === 'ADMIN'
      ? [
        { label: 'Accounts', href: '/admin/accounts', ready: true },
        { label: 'Users', href: '/admin/users', ready: true },
      ]
      : []),
  ];

  return (
    <div className="flex min-h-screen bg-neutral-100 text-neutral-900">
      <aside className="flex w-60 shrink-0 flex-col bg-neutral-900 text-neutral-100">
        <div className="flex h-16 items-center gap-2 border-b border-neutral-800 px-5">

          <span className="text-base font-semibold tracking-wide">ACCOUNTING BOOK</span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
            Menu
          </p>
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            if (!item.ready) {
              return (
                <div
                  key={item.href}
                  title="Coming next"
                  className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-neutral-400 opacity-75"
                >
                  <span>{item.label}</span>
                  <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400">
                    Soon
                  </span>
                </div>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`block cursor-pointer rounded-md px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'bg-white text-neutral-950 shadow-sm'
                    : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-neutral-800 p-4 text-xs text-neutral-400">
          Signed in as{' '}
          <span className="font-medium text-neutral-200">{user.role}</span>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold text-slate-800">
              Hello, {user.username}
            </h1>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              {user.role}
            </span>
          </div>

          <div className="flex items-center gap-4">
            {companies.length > 0 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="company-switcher"
                  className="text-xs font-medium text-slate-500"
                >
                  Company:
                </label>
                <Select
                  id="company-switcher"
                  value={activeCompanyId}
                  onChange={(e) => handleSelectCompany(e.target.value)}
                  className="py-1.5 font-medium"
                >
                  {companies.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="cursor-pointer rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Logout
            </button>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
