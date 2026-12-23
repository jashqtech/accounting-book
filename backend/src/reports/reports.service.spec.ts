import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { BalanceType, TransactionStatus } from '@prisma/client';
import { EncryptionService } from '../common/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

interface MockAccount {
  id: string;
  companyId: string;
  code: string;
  name: string;
  groupName: string;
  openingBalance: number;
  openingBalanceType: BalanceType;
  isActive: boolean;
  isOwnAccount: boolean;
}

interface MockTransaction {
  id: string;
  companyId: string;
  date: Date;
  createdAt: Date;
  token: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  convertedAmount: number;
  debitAccountId: string;
  debitCommission: number;
  creditAccountId: string;
  creditCommission: number;
  remarks: string | null;
  status: TransactionStatus;
}

describe('ReportsService - Own Account Stocks', () => {
  let service: ReportsService;
  let encryption: EncryptionService;
  let accounts: MockAccount[];
  let transactions: MockTransaction[];

  beforeEach(() => {
    encryption = new EncryptionService();
    accounts = [];
    transactions = [];

    const prismaMock = {
      account: {
        findFirst: jest.fn(
          async ({ where }: { where: Record<string, unknown> }) => {
            return (
              accounts.find((a) => {
                if (where.id && a.id !== where.id) return false;
                if (where.companyId && a.companyId !== where.companyId) {
                  return false;
                }
                if (
                  where.isOwnAccount !== undefined &&
                  a.isOwnAccount !== where.isOwnAccount
                ) {
                  return false;
                }
                if (
                  where.isActive !== undefined &&
                  a.isActive !== where.isActive
                ) {
                  return false;
                }
                return true;
              }) ?? null
            );
          },
        ),
      },
      transaction: {
        findMany: jest.fn(
          async ({
            where,
            include,
          }: {
            where: {
              companyId?: string;
              status?: TransactionStatus;
              OR?: Array<{
                debitAccountId?: string;
                creditAccountId?: string;
              }>;
            };
            include?: Record<string, unknown>;
          }) => {
            const matched = transactions
              .filter((tx) => {
                if (where.companyId && tx.companyId !== where.companyId) {
                  return false;
                }
                if (where.status && tx.status !== where.status) return false;
                if (where.OR && where.OR.length > 0) {
                  const orMatch = where.OR.some(
                    (cond) =>
                      (cond.debitAccountId &&
                        tx.debitAccountId === cond.debitAccountId) ||
                      (cond.creditAccountId &&
                        tx.creditAccountId === cond.creditAccountId),
                  );
                  if (!orMatch) return false;
                }
                return true;
              })
              .sort(
                (a, b) =>
                  a.date.getTime() - b.date.getTime() ||
                  a.createdAt.getTime() - b.createdAt.getTime(),
              );

            if (!include) return matched;

            return matched.map((tx) => {
              const dAcc = accounts.find((a) => a.id === tx.debitAccountId);
              const cAcc = accounts.find((a) => a.id === tx.creditAccountId);
              return {
                ...tx,
                debitAccount: dAcc
                  ? { id: dAcc.id, code: dAcc.code, name: dAcc.name }
                  : null,
                creditAccount: cAcc
                  ? { id: cAcc.id, code: cAcc.code, name: cAcc.name }
                  : null,
              };
            });
          },
        ),
      },
    } as unknown as PrismaService;

    service = new ReportsService(prismaMock, encryption);
  });

  function addAccount(
    overrides: Partial<MockAccount> & { id: string; code: string; name: string },
  ) {
    accounts.push({
      companyId: 'comp-1',
      groupName: encryption.encrypt('Cash Accounts')!,
      openingBalance: 0,
      openingBalanceType: BalanceType.DR,
      isActive: true,
      isOwnAccount: false,
      ...overrides,
      name: encryption.encrypt(overrides.name)!,
    });
  }

  function addTx(
    overrides: Partial<MockTransaction> & {
      id: string;
      token: string;
      amount: number;
      debitAccountId: string;
      creditAccountId: string;
    },
  ) {
    const currency = overrides.currency ?? 'AED';
    const exchangeRate = overrides.exchangeRate ?? 1;
    const convertedAmount =
      overrides.convertedAmount ?? Number((overrides.amount * exchangeRate).toFixed(3));
    transactions.push({
      companyId: 'comp-1',
      date: new Date('2026-12-20T00:00:00.000Z'),
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
      currency,
      exchangeRate,
      convertedAmount,
      debitCommission: 0,
      creditCommission: 0,
      status: TransactionStatus.APPROVED,
      ...overrides,
      token: encryption.encrypt(overrides.token)!,
      remarks: overrides.remarks ? encryption.encrypt(overrides.remarks)! : null,
    });
  }

  it('throws BadRequestException when companyId is missing', async () => {
    await expect(service.getStocks('')).rejects.toThrow(BadRequestException);
  });

  it('returns empty state with ownAccount=null when no Own Account is configured', async () => {
    addAccount({ id: 'acc-1', code: '101', name: 'Party A', isOwnAccount: false });
    addAccount({ id: 'acc-2', code: '102', name: 'Party B', isOwnAccount: false });
    addTx({
      id: 'tx-1',
      token: 'TKN-1',
      amount: 50000,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    const result = await service.getStocks('comp-1', 'AED');
    expect(result.ownAccount).toBeNull();
    expect(result.rows).toEqual([]);
    expect(result.currencySummaries).toEqual([]);
    expect(result.totals).toEqual({
      crAmount: 0,
      drAmount: 0,
      balance: 0,
      balanceType: 'Dr',
    });
  });

  it('tracks only Own Account debits/credits and ignores third-party & non-approved transactions', async () => {
    addAccount({
      id: 'own-1',
      code: '100',
      name: 'My Cash Vault',
      openingBalance: 10000,
      openingBalanceType: BalanceType.DR,
      isOwnAccount: true,
    });
    addAccount({ id: 'party-a', code: '201', name: 'KOLKATTA' });
    addAccount({ id: 'party-b', code: '202', name: 'SURAJ' });

    // 1. Approved Debit to Own Account (+50,000, minus 100 debit commission = +49,900 Dr)
    addTx({
      id: 'tx-000001',
      date: new Date('2026-12-20T00:00:00.000Z'),
      createdAt: new Date('2026-12-20T09:00:00.000Z'),
      token: 'TKN-IN',
      amount: 50000,
      debitAccountId: 'own-1',
      debitCommission: 100,
      creditAccountId: 'party-a',
      remarks: 'Cash received',
    });

    // 2. Approved Credit from Own Account (-20,000, plus 50 credit commission = -20,050 Cr)
    addTx({
      id: 'tx-000002',
      date: new Date('2026-12-21T00:00:00.000Z'),
      createdAt: new Date('2026-12-21T09:00:00.000Z'),
      token: 'TKN-OUT',
      amount: 20000,
      debitAccountId: 'party-b',
      creditAccountId: 'own-1',
      creditCommission: 50,
    });

    // 3. Third-party transaction (must NOT appear in Own Account stocks)
    addTx({
      id: 'tx-000003',
      token: 'TKN-OTHER',
      amount: 99999,
      debitAccountId: 'party-a',
      creditAccountId: 'party-b',
    });

    // 4. Pending transaction on Own Account (must NOT appear)
    addTx({
      id: 'tx-000004',
      token: 'TKN-PENDING',
      amount: 25000,
      debitAccountId: 'own-1',
      creditAccountId: 'party-a',
      status: TransactionStatus.PENDING,
    });

    // 5. Deleted transaction on Own Account (must NOT appear)
    addTx({
      id: 'tx-000005',
      token: 'TKN-DEL',
      amount: 15000,
      debitAccountId: 'party-b',
      creditAccountId: 'own-1',
      status: TransactionStatus.DELETED,
    });

    const result = await service.getStocks('comp-1', 'AED');
    expect(result.ownAccount).toEqual({
      id: 'own-1',
      code: '100',
      name: 'My Cash Vault',
    });
    expect(result.openingBalance).toEqual({ amount: 10000, type: 'Dr' });
    expect(result.rows).toHaveLength(2);

    expect(result.rows[0]).toMatchObject({
      particular: 'KOLKATTA',
      narration: 'TKN-IN (Cash received)',
      drAmount: 49900,
      crAmount: 0,
      balance: 59900, // 10000 + 49900
      balanceType: 'Dr',
    });

    expect(result.rows[1]).toMatchObject({
      particular: 'SURAJ',
      narration: 'TKN-OUT',
      drAmount: 0,
      crAmount: 20050,
      balance: 39850, // 59900 - 20050
      balanceType: 'Dr',
    });

    expect(result.totals).toEqual({
      drAmount: 49900,
      crAmount: 20050,
      balance: 39850,
      balanceType: 'Dr',
    });
  });

  it('shows per-currency stocks accurately and computes ALL in AED equivalent', async () => {
    addAccount({
      id: 'own-1',
      code: '100',
      name: 'Global Vault',
      openingBalance: 10000,
      openingBalanceType: BalanceType.DR,
      isOwnAccount: true,
    });
    addAccount({ id: 'party-a', code: '201', name: 'Dubai Desk' });

    // AED inward: +5,000 AED
    addTx({
      id: 'tx-aed-1',
      date: new Date('2026-12-20T00:00:00.000Z'),
      token: 'AED-1',
      amount: 5000,
      currency: 'AED',
      exchangeRate: 1,
      convertedAmount: 5000,
      debitAccountId: 'own-1',
      creditAccountId: 'party-a',
    });

    // USD inward: +1,000 USD @ 3.67 = 3,670 AED, with 3.67 AED (= 1 USD) debitCommission
    addTx({
      id: 'tx-usd-1',
      date: new Date('2026-12-21T00:00:00.000Z'),
      token: 'USD-1',
      amount: 1000,
      currency: 'USD',
      exchangeRate: 3.67,
      convertedAmount: 3670,
      debitAccountId: 'own-1',
      debitCommission: 3.67,
      creditAccountId: 'party-a',
    });

    // USD outward: -250 USD @ 3.67 = 917.5 AED, 0 commission
    addTx({
      id: 'tx-usd-2',
      date: new Date('2026-12-22T00:00:00.000Z'),
      token: 'USD-2',
      amount: 250,
      currency: 'USD',
      exchangeRate: 3.67,
      convertedAmount: 917.5,
      debitAccountId: 'party-a',
      creditAccountId: 'own-1',
    });

    // Check USD view: opening balance is 0 (AED opening balance is not added to USD)
    const usdStocks = await service.getStocks('comp-1', 'USD');
    expect(usdStocks.currency).toBe('USD');
    expect(usdStocks.openingBalance).toEqual({ amount: 0, type: 'Dr' });
    expect(usdStocks.rows).toHaveLength(2);
    expect(usdStocks.rows[0].drAmount).toBe(999);
    expect(usdStocks.rows[0].balance).toBe(999);
    expect(usdStocks.rows[1].crAmount).toBe(250);
    expect(usdStocks.rows[1].balance).toBe(749);
    expect(usdStocks.totals).toEqual({
      drAmount: 999,
      crAmount: 250,
      balance: 749,
      balanceType: 'Dr',
    });

    // Currency summaries present in response regardless of selected filter (AED first)
    expect(usdStocks.currencySummaries).toEqual([
      {
        currency: 'AED',
        balance: 15000, // 10000 opening + 5000
        balanceType: 'Dr',
        totalDr: 5000,
        totalCr: 0,
        transactionCount: 1,
      },
      {
        currency: 'USD',
        balance: 749,
        balanceType: 'Dr',
        totalDr: 999,
        totalCr: 250,
        transactionCount: 2,
      },
    ]);

    // Check ALL (AED Equivalent) view: 10,000 + 5,000 + (3,670 - 3.67) - 917.5 = 17,748.83 Dr
    const allStocks = await service.getStocks('comp-1', 'ALL');
    expect(allStocks.currency).toBe('ALL');
    expect(allStocks.openingBalance).toEqual({ amount: 10000, type: 'Dr' });
    expect(allStocks.rows).toHaveLength(3);
    expect(allStocks.totals).toEqual({
      drAmount: 8666.33, // 5000 + 3666.33
      crAmount: 917.5,
      balance: 17748.83,
      balanceType: 'Dr',
    });
  });

  it('handles negative (Cr) balance when Own Account pays out more than available', async () => {
    addAccount({
      id: 'own-1',
      code: '100',
      name: 'My Vault',
      openingBalance: 0,
      openingBalanceType: BalanceType.DR,
      isOwnAccount: true,
    });
    addAccount({ id: 'party-a', code: '201', name: 'Party A' });

    addTx({
      id: 'tx-1',
      token: 'TKN-1',
      amount: 1000,
      currency: 'EUR',
      exchangeRate: 4,
      debitAccountId: 'party-a',
      creditAccountId: 'own-1',
    });

    const eurStocks = await service.getStocks('comp-1', 'EUR');
    expect(eurStocks.totals).toEqual({
      drAmount: 0,
      crAmount: 1000,
      balance: 1000,
      balanceType: 'Cr',
    });
  });
});
