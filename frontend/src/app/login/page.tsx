'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  apiFetch,
  AuthUser,
  getAuthToken,
  saveAuthSession,
} from '@/lib/api';

interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

export default function LoginPage() {
  const router = useRouter();
  const [loginType, setLoginType] = useState<'USER' | 'ADMIN'>('USER');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (getAuthToken()) {
      router.replace('/transactions');
    }
  }, [router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<LoginResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          password,
          loginType,
        }),
      });
      saveAuthSession(res.accessToken, res.user);
      router.push('/transactions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const toggleLoginType = () => {
    setError(null);
    setLoginType((prev) => (prev === 'USER' ? 'ADMIN' : 'USER'));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 text-center">

          <h1 className="text-2xl font-bold text-slate-900">
            {loginType === 'ADMIN' ? 'Admin Login' : 'User Login'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {loginType === 'ADMIN'
              ? 'Sign in with your administrator credentials'
              : 'Sign in with the account created by your admin'}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="identifier"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Username or Email
            </label>
            <input
              id="identifier"
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={
                loginType === 'ADMIN' ? 'admin' : 'Enter username or email'
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full cursor-pointer rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading
              ? 'Signing in...'
              : loginType === 'ADMIN'
                ? 'Sign in as Admin'
                : 'Sign in'}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-200 pt-4 text-center">
          <button
            type="button"
            onClick={toggleLoginType}
            className="cursor-pointer text-sm font-medium text-slate-700 hover:text-slate-950 hover:underline"
          >
            {loginType === 'USER'
              ? 'Admin login?'
              : 'Back to User login'}
          </button>
        </div>
      </div>
    </div>
  );
}
