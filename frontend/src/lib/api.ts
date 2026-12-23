export const API_URL =
  // process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';


export interface Company {
  id: string;
  name: string;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: 'ADMIN' | 'USER';
  companies: Company[];
}

export interface AccountOption {
  id: string;
  code: string;
  name: string;
  alias?: string | null;
  openingDate?: string;
  openingBalance?: string;
  openingBalanceType?: 'DR' | 'CR';
  groupName: string;
  commission: string;
  notes?: string | null;
  isActive?: boolean;
  isOwnAccount?: boolean;
  companyId: string;
}

export interface ManagedUser {
  id: string;
  username: string;
  email: string;
  role: 'ADMIN' | 'USER';
  isActive: boolean;
  companies: Company[];
  createdAt: string;
}

export interface LedgerRow {
  id: string;
  tranId: string;
  date: string;
  particular: string;
  narration: string;
  brokerage: number;
  crAmount: number;
  drAmount: number;
  balance: number;
  balanceType: 'Dr' | 'Cr';
}

export interface LedgerResponse {
  account: { id: string; code: string; name: string };
  openingBalance: { amount: number; type: 'Dr' | 'Cr' };
  rows: LedgerRow[];
  totals: {
    brokerage: number;
    crAmount: number;
    drAmount: number;
    balance: number;
    balanceType: 'Dr' | 'Cr';
  };
}

export interface StockRow {
  id: string;
  tranId: string;
  date: string;
  particular: string;
  narration: string;
  currency: string;
  crAmount: number;
  drAmount: number;
  balance: number;
  balanceType: 'Dr' | 'Cr';
}

export interface CurrencyStockSummary {
  currency: string;
  balance: number;
  balanceType: 'Dr' | 'Cr';
  totalDr: number;
  totalCr: number;
  transactionCount: number;
}

export interface StocksResponse {
  currency: string;
  ownAccount: { id: string; code: string; name: string } | null;
  openingBalance: { amount: number; type: 'Dr' | 'Cr' };
  rows: StockRow[];
  currencySummaries: CurrencyStockSummary[];
  totals: {
    crAmount: number;
    drAmount: number;
    balance: number;
    balanceType: 'Dr' | 'Cr';
  };
}

export type TransactionStatus = 'APPROVED' | 'PENDING' | 'DELETED';

export const BASE_CURRENCY = 'AED';

export const CURRENCY_OPTIONS = [
  { code: 'AED', label: 'AED' },
  { code: 'INR', label: 'INR (₹)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'GBP', label: 'GBP (£)' },
  { code: 'SGD', label: 'SGD' },
  { code: 'CAD', label: 'CAD' },
  { code: 'AUD', label: 'AUD' },
] as const;

export interface TransactionRecord {
  id: string;
  companyId: string;
  date: string;
  token: string;
  amount: string;
  currency: string;
  exchangeRate: string;
  convertedAmount: string;
  debitAccountId: string;
  debitAccount: { id: string; code: string; name: string };
  debitRate: string;
  debitCommission: string;
  creditAccountId: string;
  creditAccount: { id: string; code: string; name: string };
  creditRate: string;
  creditCommission: string;
  remarks: string | null;
  status: TransactionStatus;
  createdBy: { id: string; username: string };
  createdAt: string;
}

const TOKEN_KEY = 'accbooks_token';
const USER_KEY = 'accbooks_user';
const COMPANY_KEY = 'accbooks_company_id';

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function getStoredCompanyId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(COMPANY_KEY);
}

export function setStoredCompanyId(companyId: string) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(COMPANY_KEY, companyId);
  window.dispatchEvent(new Event('accbooks:session'));
}

export function saveAuthSession(token: string, user: AuthUser) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  const currentCompany = localStorage.getItem(COMPANY_KEY);
  const validCompany = user.companies.find((c) => c.id === currentCompany);
  if (validCompany) {
    localStorage.setItem(COMPANY_KEY, validCompany.id);
  } else if (user.companies.length > 0) {
    localStorage.setItem(COMPANY_KEY, user.companies[0].id);
  }
  window.dispatchEvent(new Event('accbooks:session'));
}

export function clearAuthSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(COMPANY_KEY);
  window.dispatchEvent(new Event('accbooks:session'));
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && typeof window !== 'undefined' && path !== '/auth/login') {
    clearAuthSession();
    window.location.replace('/login');
    throw new Error('Session expired');
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(errBody.message)) {
        message = errBody.message.join(', ');
      } else if (errBody.message) {
        message = errBody.message;
      }
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

/**
 * Formats a raw stored value (1000 raw units = 1.000 display unit,
 * 1 raw unit = 0.001 display unit) with always 3 digits after '.'.
 */
export function formatAmount(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '0.000';
  const scaled = num / 1000;
  if (Math.abs(scaled) < 0.0005) return '0.000';
  return scaled.toFixed(3);
}

/**
 * Formats an FX multiplier rate without dividing by 1000 (e.g. 34, 3.67, 0.044).
 */
export function formatFxRate(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '1';
  return String(Number(num.toFixed(6)));
}

/**
 * Parses a 3-decimal display string (e.g. "100.000", "6400.000", "0.001", "-0.003")
 * back into raw numeric units (100000, 6400000, 1, -3).
 */
export function parseNumericInput(value: string): number {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return NaN;
  const isNegative = trimmed.startsWith('-');
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (!digits) return NaN;
  const num = Number(digits);
  if (Number.isNaN(num)) return NaN;
  return isNegative ? -num : num;
}

export function formatDotNumberInput(rawValue: string): string {
  const digitsRaw = rawValue.replace(/[^0-9]/g, '');
  if (!digitsRaw) return '';
  const strippedLeading = digitsRaw.replace(/^0+/, '');
  if (!strippedLeading) return '';
  const padded = strippedLeading.padStart(4, '0');
  return `${padded.slice(0, -3)}.${padded.slice(-3)}`;
}

export function formatSignedDotNumberInput(rawValue: string): string {
  const isNegative = rawValue.trimStart().startsWith('-');
  const digitsRaw = rawValue.replace(/[^0-9]/g, '');
  if (!digitsRaw) return isNegative ? '-' : '';
  const strippedLeading = digitsRaw.replace(/^0+/, '');
  if (!strippedLeading) return isNegative ? '-' : '';
  const padded = strippedLeading.padStart(4, '0');
  const formatted = `${padded.slice(0, -3)}.${padded.slice(-3)}`;
  return isNegative ? `-${formatted}` : formatted;
}

export function formatDotNumberFromValue(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '';
  return formatAmount(Math.abs(num));
}

export function formatSignedDotNumberFromValue(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '';
  return formatAmount(num);
}
