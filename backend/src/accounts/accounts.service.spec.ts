import { jest } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { BalanceType } from '@prisma/client';
import { CompanyAccessService } from '../common/company-access.service';
import { EncryptionService } from '../common/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';

interface MockAccountRow {
  id: string;
  companyId: string;
  code: string;
  name: string;
  alias: string | null;
  openingDate: Date;
  openingBalance: number;
  openingBalanceType: BalanceType;
  groupName: string;
  commission: number;
  notes: string | null;
  isActive: boolean;
  isOwnAccount: boolean;
}

describe('AccountsService - Own Account', () => {
  let service: AccountsService;
  let encryption: EncryptionService;
  let store: MockAccountRow[];
  let txCountMock: jest.Mock;

  beforeEach(() => {
    encryption = new EncryptionService();
    store = [];
    txCountMock = jest.fn().mockResolvedValue(0);

    const accountDelegate = {
      findMany: jest.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        return store.filter((row) => {
          if (where?.isActive !== undefined && row.isActive !== where.isActive) {
            return false;
          }
          if (where?.companyId !== undefined && row.companyId !== where.companyId) {
            return false;
          }
          return true;
        });
      }),
      findUnique: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id) {
          return store.find((r) => r.id === where.id) ?? null;
        }
        const composite = where.companyId_code as
          | { companyId: string; code: string }
          | undefined;
        if (composite) {
          return (
            store.find(
              (r) =>
                r.companyId === composite.companyId && r.code === composite.code,
            ) ?? null
          );
        }
        return null;
      }),
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return (
          store.find((r) => {
            if (where.companyId && r.companyId !== where.companyId) return false;
            if (
              where.isOwnAccount !== undefined &&
              r.isOwnAccount !== where.isOwnAccount
            ) {
              return false;
            }
            if (where.isActive !== undefined && r.isActive !== where.isActive) {
              return false;
            }
            const idFilter = where.id as { not?: string } | undefined;
            if (idFilter?.not && r.id === idFilter.not) return false;
            return true;
          }) ?? null
        );
      }),
      create: jest.fn(async ({ data }: { data: Partial<MockAccountRow> }) => {
        const created: MockAccountRow = {
          id: `acc-${store.length + 1}`,
          companyId: data.companyId!,
          code: data.code!,
          name: data.name!,
          alias: data.alias ?? null,
          openingDate: data.openingDate ?? new Date(),
          openingBalance: Number(data.openingBalance ?? 0),
          openingBalanceType: data.openingBalanceType ?? BalanceType.DR,
          groupName: data.groupName!,
          commission: Number(data.commission ?? 0),
          notes: data.notes ?? null,
          isActive: data.isActive ?? true,
          isOwnAccount: data.isOwnAccount ?? false,
        };
        store.push(created);
        return created;
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<MockAccountRow>;
        }) => {
          const idx = store.findIndex((r) => r.id === where.id);
          if (idx === -1) throw new Error('Not found');
          store[idx] = { ...store[idx], ...data };
          return store[idx];
        },
      ),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const idx = store.findIndex((r) => r.id === where.id);
        const [removed] = store.splice(idx, 1);
        return removed;
      }),
    };

    const prismaMock = {
      company: {
        findUnique: jest.fn().mockResolvedValue({ id: 'comp-1' }),
      },
      account: accountDelegate,
      transaction: {
        count: txCountMock,
      },
      $transaction: jest.fn(
        async (fn: (tx: { account: typeof accountDelegate }) => Promise<unknown>) =>
          fn({ account: accountDelegate }),
      ),
    } as unknown as PrismaService;

    const companyAccessMock = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    } as unknown as CompanyAccessService;

    service = new AccountsService(prismaMock, encryption, companyAccessMock);
  });

  it('creates an Own Account and returns isOwnAccount=true in findAll', async () => {
    const created = await service.create({
      companyId: 'comp-1',
      code: '101',
      name: 'Own Cash Vault',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });

    expect(created.isOwnAccount).toBe(true);
    expect(created.name).toBe('Own Cash Vault');

    const list = await service.findAll('comp-1');
    const ownAcc = list.find((a) => a.id === created.id);
    expect(ownAcc?.isOwnAccount).toBe(true);
  });

  it('prevents creating a second Own Account in the same company', async () => {
    await service.create({
      companyId: 'comp-1',
      code: '101',
      name: 'Main Vault',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });

    await expect(
      service.create({
        companyId: 'comp-1',
        code: '102',
        name: 'Secondary Vault',
        groupName: 'Cash Accounts',
        isOwnAccount: true,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('allows one Own Account per company independently across companies', async () => {
    const acc1 = await service.create({
      companyId: 'comp-1',
      code: '101',
      name: 'Company 1 Vault',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });
    const acc2 = await service.create({
      companyId: 'comp-2',
      code: '101',
      name: 'Company 2 Vault',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });

    expect(acc1.isOwnAccount).toBe(true);
    expect(acc2.isOwnAccount).toBe(true);
  });

  it('rejects marking a Brokerage account as Own Account', async () => {
    await expect(
      service.create({
        companyId: 'comp-1',
        code: '1',
        name: 'BrokrageA/c',
        groupName: 'Brokerage',
        isOwnAccount: true,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces single Own Account on update and allows reassignment after unchecking', async () => {
    const first = await service.create({
      companyId: 'comp-1',
      code: '101',
      name: 'Vault A',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });
    const second = await service.create({
      companyId: 'comp-1',
      code: '102',
      name: 'Vault B',
      groupName: 'Cash Accounts',
      isOwnAccount: false,
    });

    // Updating the existing Own Account itself works
    const updatedFirst = await service.update(first.id, {
      name: 'Vault A Renamed',
      isOwnAccount: true,
    });
    expect(updatedFirst.isOwnAccount).toBe(true);

    // Promoting a second account while first is still Own Account fails
    await expect(
      service.update(second.id, { isOwnAccount: true }),
    ).rejects.toThrow(ConflictException);

    // Uncheck first, then promote second
    await service.update(first.id, { isOwnAccount: false });
    const promotedSecond = await service.update(second.id, {
      isOwnAccount: true,
    });
    expect(promotedSecond.isOwnAccount).toBe(true);
  });

  it('clears isOwnAccount when soft-deleting an account with transactions', async () => {
    const own = await service.create({
      companyId: 'comp-1',
      code: '101',
      name: 'Vault A',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });
    txCountMock.mockResolvedValueOnce(3);

    const removed = await service.remove(own.id);
    expect(removed.isActive).toBe(false);
    expect(removed.isOwnAccount).toBe(false);

    // Another account can now become Own Account
    const nextOwn = await service.create({
      companyId: 'comp-1',
      code: '102',
      name: 'Vault B',
      groupName: 'Cash Accounts',
      isOwnAccount: true,
    });
    expect(nextOwn.isOwnAccount).toBe(true);
  });
});
