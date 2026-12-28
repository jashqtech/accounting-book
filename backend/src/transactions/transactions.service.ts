import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TransactionStatus } from '@prisma/client';
import { CompanyAccessService } from '../common/company-access.service';
import { EncryptionService } from '../common/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';

const BASE_CURRENCY = 'AED';

function calculateCommission(amount: number, rate: number): number {
  return Number(((amount * rate) / 100000).toFixed(3));
}

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly companyAccess: CompanyAccessService,
  ) {}

  private decryptRecord<
    T extends {
      token: string;
      remarks: string | null;
      debitAccount: { id: string; code: string; name: string };
      creditAccount: { id: string; code: string; name: string };
    },
  >(tx: T): T {
    return {
      ...this.encryption.decryptTransactionText(tx),
      debitAccount: this.encryption.decryptAccount(tx.debitAccount),
      creditAccount: this.encryption.decryptAccount(tx.creditAccount),
    };
  }

  private async upsertCompanyFxRate(
    companyId: string,
    currency: string,
    exchangeRate: number,
  ): Promise<void> {
    if (currency === BASE_CURRENCY || exchangeRate <= 0) {
      return;
    }
    try {
      await this.prisma.companyCurrencyRate.upsert({
        where: { companyId_currency: { companyId, currency } },
        update: { exchangeRate },
        create: { companyId, currency, exchangeRate },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2021'
      ) {
        this.logger.warn(
          'company_currency_rates table missing; run `npx prisma db push` to persist FX rates in DB',
        );
        return;
      }
      throw err;
    }
  }

  async getFxRates(
    userId: string,
    companyId: string,
  ): Promise<Record<string, number>> {
    await this.companyAccess.assertCompanyAccess(userId, companyId);
    try {
      const rows = await this.prisma.companyCurrencyRate.findMany({
        where: { companyId },
        select: { currency: true, exchangeRate: true },
      });
      const rates: Record<string, number> = {};
      for (const row of rows) {
        const val = Number(row.exchangeRate);
        if (row.currency && val > 0) {
          rates[row.currency] = val;
        }
      }
      return rates;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2021'
      ) {
        this.logger.warn(
          'company_currency_rates table missing; returning empty FX rates until `npx prisma db push` is run',
        );
        return {};
      }
      throw err;
    }
  }

  async create(userId: string, dto: CreateTransactionDto) {
    await this.companyAccess.assertCompanyAccess(userId, dto.companyId);

    if (dto.debitAccountId === dto.creditAccountId) {
      throw new BadRequestException(
        'Debit and Credit accounts must be different',
      );
    }

    if (dto.amount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    const [debitAccount, creditAccount] = await Promise.all([
      this.prisma.account.findFirst({
        where: {
          id: dto.debitAccountId,
          companyId: dto.companyId,
          isActive: true,
        },
      }),
      this.prisma.account.findFirst({
        where: {
          id: dto.creditAccountId,
          companyId: dto.companyId,
          isActive: true,
        },
      }),
    ]);

    if (!debitAccount || !creditAccount) {
      throw new BadRequestException(
        'Invalid Debit or Credit account for this company',
      );
    }

    const currency = dto.currency?.trim().toUpperCase() || BASE_CURRENCY;
    const exchangeRate =
      currency === BASE_CURRENCY ? 1 : (dto.exchangeRate ?? 1);
    if (exchangeRate <= 0) {
      throw new BadRequestException('Exchange rate must be greater than 0');
    }
    const convertedAmount = Number((dto.amount * exchangeRate).toFixed(3));

    const debitRate = (dto.debitRate ?? 0) * exchangeRate;
    const creditRate = (dto.creditRate ?? 0) * exchangeRate;
    const debitCommission = calculateCommission(convertedAmount, debitRate);
    const creditCommission = calculateCommission(convertedAmount, creditRate);

    const created = await this.prisma.transaction.create({
      data: {
        companyId: dto.companyId,
        date: dto.date ? new Date(dto.date) : new Date(),
        token: this.encryption.encrypt(dto.token.trim()),
        amount: dto.amount,
        currency,
        exchangeRate,
        convertedAmount,
        debitAccountId: dto.debitAccountId,
        debitRate,
        debitCommission,
        creditAccountId: dto.creditAccountId,
        creditRate,
        creditCommission,
        remarks: this.encryption.encrypt(dto.remarks?.trim() || null) ?? null,
        status: dto.status ?? TransactionStatus.PENDING,
        createdById: userId,
      },
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
    await this.upsertCompanyFxRate(dto.companyId, currency, exchangeRate);
    return this.decryptRecord(created);
  }

  async findAll(
    userId: string,
    companyId: string,
    status?: string,
    search?: string,
    date?: string,
  ) {
    await this.companyAccess.assertCompanyAccess(userId, companyId);

    const normalizedStatus = status?.toUpperCase();
    const validStatus =
      normalizedStatus === 'APPROVED' ||
      normalizedStatus === 'PENDING' ||
      normalizedStatus === 'DELETED'
        ? (normalizedStatus as TransactionStatus)
        : undefined;

    let dateFilter: { gte: Date; lte: Date } | undefined;
    if (date?.trim()) {
      const trimmedDate = date.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
        throw new BadRequestException(
          'Invalid date format. Expected YYYY-MM-DD',
        );
      }
      const start = new Date(`${trimmedDate}T00:00:00.000Z`);
      const end = new Date(`${trimmedDate}T23:59:59.999Z`);
      if (
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime()) ||
        start.toISOString().slice(0, 10) !== trimmedDate
      ) {
        throw new BadRequestException('Invalid date');
      }
      dateFilter = { gte: start, lte: end };
    }

    const trimmedSearch = search?.trim().toLowerCase();

    const rows = await this.prisma.transaction.findMany({
      where: {
        companyId,
        ...(dateFilter ? { date: dateFilter } : {}),
        ...(validStatus
          ? { status: validStatus }
          : { status: { not: TransactionStatus.DELETED } }),
      },
      orderBy: [{ createdAt: 'desc' }],
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });

    const decrypted = rows.map((tx) => this.decryptRecord(tx));

    if (!trimmedSearch) {
      return decrypted;
    }

    return decrypted.filter(
      (tx) =>
        tx.token.toLowerCase().includes(trimmedSearch) ||
        (tx.remarks?.toLowerCase().includes(trimmedSearch) ?? false) ||
        tx.debitAccount.name.toLowerCase().includes(trimmedSearch) ||
        tx.creditAccount.name.toLowerCase().includes(trimmedSearch),
    );
  }

  async update(userId: string, id: string, dto: UpdateTransactionDto) {
    const existing = await this.prisma.transaction.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('Transaction not found');
    }
    await this.companyAccess.assertCompanyAccess(userId, existing.companyId);

    const nextAmount = dto.amount ?? Number(existing.amount);
    if (nextAmount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    const nextDebitAccountId = dto.debitAccountId ?? existing.debitAccountId;
    const nextCreditAccountId = dto.creditAccountId ?? existing.creditAccountId;
    if (nextDebitAccountId === nextCreditAccountId) {
      throw new BadRequestException(
        'Debit and Credit accounts must be different',
      );
    }

    if (dto.debitAccountId || dto.creditAccountId) {
      const [debitAccount, creditAccount] = await Promise.all([
        this.prisma.account.findFirst({
          where: {
            id: nextDebitAccountId,
            companyId: existing.companyId,
            isActive: true,
          },
        }),
        this.prisma.account.findFirst({
          where: {
            id: nextCreditAccountId,
            companyId: existing.companyId,
            isActive: true,
          },
        }),
      ]);
      if (!debitAccount || !creditAccount) {
        throw new BadRequestException(
          'Invalid Debit or Credit account for this company',
        );
      }
    }

    const nextCurrency =
      dto.currency !== undefined
        ? dto.currency.trim().toUpperCase() || BASE_CURRENCY
        : existing.currency;
    const nextExchangeRate =
      nextCurrency === BASE_CURRENCY
        ? 1
        : (dto.exchangeRate ?? Number(existing.exchangeRate));
    if (nextExchangeRate <= 0) {
      throw new BadRequestException('Exchange rate must be greater than 0');
    }
    const convertedAmount = Number((nextAmount * nextExchangeRate).toFixed(3));

    const nextDebitRate =
      dto.debitRate !== undefined
        ? dto.debitRate * nextExchangeRate
        : Number(existing.debitRate);
    const nextCreditRate =
      dto.creditRate !== undefined
        ? dto.creditRate * nextExchangeRate
        : Number(existing.creditRate);
    const debitCommission = calculateCommission(convertedAmount, nextDebitRate);
    const creditCommission = calculateCommission(
      convertedAmount,
      nextCreditRate,
    );

    const updated = await this.prisma.transaction.update({
      where: { id },
      data: {
        ...(dto.date !== undefined ? { date: new Date(dto.date) } : {}),
        ...(dto.token !== undefined
          ? {
              token: this.encryption.encrypt(dto.token.trim()),
            }
          : {}),
        amount: nextAmount,
        currency: nextCurrency,
        exchangeRate: nextExchangeRate,
        convertedAmount,
        debitAccountId: nextDebitAccountId,
        debitRate: nextDebitRate,
        debitCommission,
        creditAccountId: nextCreditAccountId,
        creditRate: nextCreditRate,
        creditCommission,
        ...(dto.remarks !== undefined
          ? {
              remarks:
                this.encryption.encrypt(dto.remarks?.trim() || null) ?? null,
            }
          : {}),
      },
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
    const rateChanged =
      dto.exchangeRate !== undefined &&
      Number(dto.exchangeRate) !== Number(existing.exchangeRate);
    const currencyChanged =
      dto.currency !== undefined && nextCurrency !== existing.currency;
    if (rateChanged || currencyChanged) {
      await this.upsertCompanyFxRate(
        existing.companyId,
        nextCurrency,
        nextExchangeRate,
      );
    }
    return this.decryptRecord(updated);
  }

  async updateStatus(userId: string, id: string, status: TransactionStatus) {
    const existing = await this.prisma.transaction.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('Transaction not found');
    }
    await this.companyAccess.assertCompanyAccess(userId, existing.companyId);

    const updated = await this.prisma.transaction.update({
      where: { id },
      data: { status },
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
    return this.decryptRecord(updated);
  }
}
