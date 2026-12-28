'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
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

const SIDEBAR_KEY = 'accbooks_sidebar_hidden';
const SIDEBAR_EVENT = 'accbooks:sidebar';

function subscribeSidebar(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => { };
  window.addEventListener(SIDEBAR_EVENT, callback);
  return () => window.removeEventListener(SIDEBAR_EVENT, callback);
}

function getSidebarHiddenSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(SIDEBAR_KEY) === 'true';
}

function getSidebarServerSnapshot(): boolean {
  return false;
}

function toggleSidebarStorage() {
  if (typeof window === 'undefined') return;
  const next = localStorage.getItem(SIDEBAR_KEY) !== 'true';
  localStorage.setItem(SIDEBAR_KEY, String(next));
  window.dispatchEvent(new Event(SIDEBAR_EVENT));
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
  const sidebarHidden = useSyncExternalStore(
    subscribeSidebar,
    getSidebarHiddenSnapshot,
    getSidebarServerSnapshot,
  );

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
    <div className="flex h-screen overflow-hidden bg-neutral-100 text-neutral-900 print:block print:h-auto print:overflow-visible print:bg-white">
      <aside
        aria-hidden={sidebarHidden}
        className={`flex h-full shrink-0 flex-col overflow-hidden bg-neutral-900 text-neutral-100 transition-all duration-200 print:hidden ${sidebarHidden ? 'w-0' : 'w-56'
          }`}
      >
        <div className="flex h-16 w-56 shrink-0 items-center justify-between border-b border-neutral-800 px-5">
          <span className="text-base font-semibold tracking-wide whitespace-nowrap">
            ACCOUNTING BOOK
          </span>
        </div>

        <nav className="scrollbar-dark w-56 flex-1 space-y-1 overflow-y-auto px-3 py-4">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
            Menu
          </p>
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                tabIndex={sidebarHidden ? -1 : 0}
                className={`block cursor-pointer rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition ${isActive
                    ? 'bg-white text-neutral-950 shadow-sm'
                    : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                  }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* <div className="w-56 border-t border-neutral-800 p-4 text-xs whitespace-nowrap text-neutral-400">
          Signed in as{' '}
          <span className="font-medium text-neutral-200">{user.role}</span>
        </div> */}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden print:block print:overflow-visible">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 print:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleSidebarStorage}
              title={sidebarHidden ? 'Show menu' : 'Hide menu'}
              aria-label={sidebarHidden ? 'Show menu' : 'Hide menu'}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:bg-neutral-100 hover:text-neutral-900"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                className="h-5 w-5"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16" />
                {sidebarHidden ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M13 9l3 3-3 3"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16 9l-3 3 3 3"
                  />
                )}
              </svg>
            </button>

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

        <main className="min-h-0 flex-1 overflow-y-auto p-5 print:overflow-visible print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
