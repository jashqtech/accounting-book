'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthUser,
  getAuthToken,
  getStoredCompanyId,
  getStoredUser,
  setStoredCompanyId,
} from '@/lib/api';

const SESSION_EVENT = 'accbooks:session';

function subscribeSession(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener('storage', handler);
  window.addEventListener(SESSION_EVENT, handler);
  return () => {
    window.removeEventListener('storage', handler);
    window.removeEventListener(SESSION_EVENT, handler);
  };
}

let cachedUserRaw: string | null = null;
let cachedUserObj: AuthUser | null = null;

function getUserSnapshot(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const token = getAuthToken();
  if (!token) {
    cachedUserRaw = null;
    cachedUserObj = null;
    return null;
  }
  const raw = localStorage.getItem('accbooks_user');
  if (raw === cachedUserRaw) return cachedUserObj;
  cachedUserRaw = raw;
  cachedUserObj = getStoredUser();
  return cachedUserObj;
}

function getServerUserSnapshot(): AuthUser | null {
  return null;
}

function getCompanySnapshot(): string {
  if (typeof window === 'undefined') return '';
  return getStoredCompanyId() ?? '';
}

function getServerCompanySnapshot(): string {
  return '';
}

export function useAuthSession(options?: { requireAdmin?: boolean }) {
  const router = useRouter();
  const requireAdmin = options?.requireAdmin ?? false;

  const user = useSyncExternalStore(
    subscribeSession,
    getUserSnapshot,
    getServerUserSnapshot,
  );
  const storedCompanyId = useSyncExternalStore(
    subscribeSession,
    getCompanySnapshot,
    getServerCompanySnapshot,
  );
  const isHydrated = useSyncExternalStore(
    subscribeSession,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!isHydrated) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (requireAdmin && user.role !== 'ADMIN') {
      router.replace('/transactions');
    }
  }, [isHydrated, user, requireAdmin, router]);

  const activeCompanyId = user
    ? storedCompanyId || (user.companies[0]?.id ?? '')
    : '';

  const setActiveCompanyId = (companyId: string) => {
    setStoredCompanyId(companyId);
  };

  return {
    user: requireAdmin && user?.role !== 'ADMIN' ? null : user,
    activeCompanyId,
    setActiveCompanyId,
  };
}
