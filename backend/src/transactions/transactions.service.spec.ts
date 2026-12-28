import { jest } from '@jest/globals';
import { TransactionStatus } from '@prisma/client';
import { CompanyAccessService } from '../common/company-access.service';
import { EncryptionService } from '../common/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from './transactions.service';

interface MockTxRow {
  id: string;
  companyId: string;
  date: Date;
  token: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  convertedAmount: number;
  debitAccountId: string;
  debitRate: number;
  debitCommission: number;
  creditAccountId: string;
  creditRate: number;
  creditCommission: number;
  remarks: string | null;
  status: TransactionStatus;
  createdById: string;
}

describe('TransactionsService - AED default & FX rate persistence', () => {
  let service: TransactionsService;
  let encryption: EncryptionService;
  let txStore: MockTxRow[];
  let rateStore: Map<string, number>;

  beforeEach(() => {
    encryption = new EncryptionService();
    txStore = [];
    rateStore = new Map();

    const prismaMock = {
      account: {
        findFirst: jest.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          companyId: 'comp-1',
          code: where.id,
          name: encryption.encrypt(`Acc ${where.id}`)!,
          isActive: true,
        })),
      },
      companyCurrencyRate: {
        upsert: jest.fn(
          async ({
            where,
            update,
            create,
          }: {
            where: { companyId_currency: { companyId: string; currency: string } };
            update: { exchangeRate: number };
            create: { companyId: string; currency: string; exchangeRate: number };
          }) => {
            const key = `${where.companyId_currency.companyId}:${where.companyId_currency.currency}`;
            const val = rateStore.has(key)
              ? update.exchangeRate
              : create.exchangeRate;
            rateStore.set(key, val);
            return {
              companyId: where.companyId_currency.companyId,
              currency: where.companyId_currency.currency,
              exchangeRate: val,
            };
          },
        ),
        findMany: jest.fn(
          async ({ where }: { where: { companyId: string } }) => {
            const rows: Array<{ currency: string; exchangeRate: number }> = [];
            for (const [key, val] of rateStore.entries()) {
              const [compId, currency] = key.split(':');
              if (compId === where.companyId) {
                rows.push({ currency, exchangeRate: val });
              }
            }
            return rows;
          },
        ),
      },
      transaction: {
        create: jest.fn(async ({ data }: { data: Partial<MockTxRow> }) => {
          const row: MockTxRow = {
            id: `tx-${txStore.length + 1}`,
            companyId: data.companyId!,
            date: data.date ?? new Date(),
            token: data.token!,
            amount: Number(data.amount),
            currency: data.currency!,
            exchangeRate: Number(data.exchangeRate),
            convertedAmount: Number(data.convertedAmount),
            debitAccountId: data.debitAccountId!,
            debitRate: Number(data.debitRate ?? 0),
            debitCommission: Number(data.debitCommission ?? 0),
            creditAccountId: data.creditAccountId!,
            creditRate: Number(data.creditRate ?? 0),
            creditCommission: Number(data.creditCommission ?? 0),
            remarks: data.remarks ?? null,
            status: data.status ?? TransactionStatus.PENDING,
            createdById: data.createdById!,
          };
          txStore.push(row);
          return {
            ...row,
            debitAccount: {
              id: row.debitAccountId,
              code: '1',
              name: encryption.encrypt('Debit Acc')!,
            },
            creditAccount: {
              id: row.creditAccountId,
              code: '2',
              name: encryption.encrypt('Credit Acc')!,
            },
            createdBy: { id: 'user-1', username: 'admin' },
          };
        }),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          return txStore.find((r) => r.id === where.id) ?? null;
        }),
        findMany: jest.fn(
          async ({
            where,
          }: {
            where: {
              companyId: string;
              date?: { gte?: Date; lte?: Date };
              status?: TransactionStatus | { not: TransactionStatus };
            };
          }) => {
            return txStore
              .filter((r) => {
                if (r.companyId !== where.companyId) return false;
                if (where.date?.gte && r.date < where.date.gte) return false;
                if (where.date?.lte && r.date > where.date.lte) return false;
                if (typeof where.status === 'string') {
                  if (r.status !== where.status) return false;
                } else if (where.status?.not && r.status === where.status.not) {
                  return false;
                }
                return true;
              })
              .map((row) => ({
                ...row,
                debitAccount: {
                  id: row.debitAccountId,
                  code: '1',
                  name: encryption.encrypt('Debit Acc')!,
                },
                creditAccount: {
                  id: row.creditAccountId,
                  code: '2',
                  name: encryption.encrypt('Credit Acc')!,
                },
                createdBy: { id: 'user-1', username: 'admin' },
              }));
          },
        ),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Partial<MockTxRow>;
          }) => {
            const idx = txStore.findIndex((r) => r.id === where.id);
            txStore[idx] = { ...txStore[idx], ...data };
            const row = txStore[idx];
            return {
              ...row,
              debitAccount: {
                id: row.debitAccountId,
                code: '1',
                name: encryption.encrypt('Debit Acc')!,
              },
              creditAccount: {
                id: row.creditAccountId,
                code: '2',
                name: encryption.encrypt('Credit Acc')!,
              },
              createdBy: { id: 'user-1', username: 'admin' },
            };
          },
        ),
      },
    } as unknown as PrismaService;

    const companyAccessMock = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    } as unknown as CompanyAccessService;

    service = new TransactionsService(
      prismaMock,
      encryption,
      companyAccessMock,
    );
  });

  it('defaults currency to AED and forces exchangeRate=1 for AED', async () => {
    const tx = await service.create('user-1', {
      companyId: 'comp-1',
      token: 'TKN-AED',
      amount: 100000,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    expect(tx.currency).toBe('AED');
    expect(tx.exchangeRate).toBe(1);
    expect(tx.convertedAmount).toBe(100000);

    const rates = await service.getFxRates('user-1', 'comp-1');
    expect(rates).toEqual({});
  });

  it('stores FX rate per currency on create and updates when changed', async () => {
    await service.create('user-1', {
      companyId: 'comp-1',
      token: 'TKN-USD-1',
      amount: 100,
      currency: 'USD',
      exchangeRate: 34,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    await service.create('user-1', {
      companyId: 'comp-1',
      token: 'TKN-INR-1',
      amount: 50000,
      currency: 'INR',
      exchangeRate: 0.044,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    expect(await service.getFxRates('user-1', 'comp-1')).toEqual({
      USD: 34,
      INR: 0.044,
    });

    // Later transaction updates USD FX rate to 35
    await service.create('user-1', {
      companyId: 'comp-1',
      token: 'TKN-USD-2',
      amount: 200,
      currency: 'USD',
      exchangeRate: 35,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    expect(await service.getFxRates('user-1', 'comp-1')).toEqual({
      USD: 35,
      INR: 0.044,
    });

    // Editing remarks on the older USD=34 transaction does NOT overwrite latest 35 rate
    await service.update('user-1', 'tx-1', {
      remarks: 'Fixed typo',
      exchangeRate: 34,
    });

    expect(await service.getFxRates('user-1', 'comp-1')).toEqual({
      USD: 35,
      INR: 0.044,
    });

    // Explicitly changing exchangeRate on an update updates the stored rate
    await service.update('user-1', 'tx-1', {
      exchangeRate: 36,
    });

    expect(await service.getFxRates('user-1', 'comp-1')).toEqual({
      USD: 36,
      INR: 0.044,
    });
  });

  it('filters transactions by a specific date when date query is provided', async () => {
    await service.create('user-1', {
      companyId: 'comp-1',
      date: '2026-12-27T00:00:00.000Z',
      token: 'TKN-YESTERDAY',
      amount: 100000,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    await service.create('user-1', {
      companyId: 'comp-1',
      date: '2026-12-28T00:00:00.000Z',
      token: 'TKN-TODAY',
      amount: 200000,
      debitAccountId: 'acc-1',
      creditAccountId: 'acc-2',
    });

    const todayRows = await service.findAll(
      'user-1',
      'comp-1',
      undefined,
      undefined,
      '2026-12-28',
    );
    expect(todayRows).toHaveLength(1);
    expect(todayRows[0].token).toBe('TKN-TODAY');

    const allRows = await service.findAll('user-1', 'comp-1');
    expect(allRows).toHaveLength(2);

    await expect(
      service.findAll('user-1', 'comp-1', undefined, undefined, '2026-02-30'),
    ).rejects.toThrow('Invalid date');
  });
});
