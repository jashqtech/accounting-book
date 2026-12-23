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

function insertSingleThousandDot(intDigits: string): string {
  if (intDigits.length <= 3) return intDigits;
  return `${intDigits.slice(0, -3)}.${intDigits.slice(-3)}`;
}

export function formatAmount(
  value: string | number,
  maxDecimals = 3,
): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '0';
  const rounded = maxDecimals >= 0 ? Number(num.toFixed(maxDecimals)) : num;
  const isNegative = rounded < 0;
  const absStr = String(Math.abs(rounded));
  const [intPart, decPart] = absStr.split('.');
  const formattedInt = insertSingleThousandDot(intPart);
  const result = decPart ? `${formattedInt},${decPart}` : formattedInt;
  return isNegative && rounded !== 0 ? `-${result}` : result;
}

export function parseNumericInput(value: string): number {
  const cleaned = value.replace(/\./g, '').replace(',', '.').trim();
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? NaN : num;
}

export function formatDotNumberInput(rawValue: string): string {
  const stripped = rawValue.replace(/[^0-9,]/g, '');
  if (!stripped) return '';

  const firstCommaIndex = stripped.indexOf(',');
  const hasComma = firstCommaIndex !== -1;
  const intPartRaw = hasComma ? stripped.slice(0, firstCommaIndex) : stripped;
  const decPartRaw = hasComma
    ? stripped.slice(firstCommaIndex + 1).replace(/,/g, '')
    : '';

  const normalizedInt = intPartRaw
    ? intPartRaw.replace(/^0+(?=\d)/, '')
    : '0';
  const formattedInt = insertSingleThousandDot(normalizedInt);

  return hasComma ? `${formattedInt},${decPartRaw}` : formattedInt;
}

export function formatSignedDotNumberInput(rawValue: string): string {
  const isNegative = rawValue.trimStart().startsWith('-');
  const formatted = formatDotNumberInput(rawValue);
  if (!formatted) {
    return isNegative ? '-' : '';
  }
  return isNegative ? `-${formatted}` : formatted;
}

export function formatDotNumberFromValue(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '';
  return formatDotNumberInput(String(Math.abs(num)).replace('.', ','));
}

export function formatSignedDotNumberFromValue(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return '';
  const absFormatted = formatDotNumberInput(
    String(Math.abs(num)).replace('.', ','),
  );
  return num < 0 ? `-${absFormatted}` : absFormatted;
}
