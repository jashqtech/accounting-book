import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { TransactionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';

function calculateCommission(amount: number, rate: number): number {
  return Number(((amount * rate) / 100000).toFixed(3));
}

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateTransactionDto) {
    if (dto.debitAccountId === dto.creditAccountId) {
      throw new BadRequestException('Debit and Credit accounts must be different');
    }

    if (dto.amount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    const [debitAccount, creditAccount] = await Promise.all([
      this.prisma.account.findFirst({
        where: { id: dto.debitAccountId, companyId: dto.companyId, isActive: true },
      }),
      this.prisma.account.findFirst({
        where: { id: dto.creditAccountId, companyId: dto.companyId, isActive: true },
      }),
    ]);

    if (!debitAccount || !creditAccount) {
      throw new BadRequestException('Invalid Debit or Credit account for this company');
    }

    const currency = dto.currency?.trim().toUpperCase() || 'INR';
    const exchangeRate = currency === 'INR' ? 1 : (dto.exchangeRate ?? 1);
    if (exchangeRate <= 0) {
      throw new BadRequestException('Exchange rate must be greater than 0');
    }
    const convertedAmount = Number((dto.amount * exchangeRate).toFixed(3));

    const debitRate = (dto.debitRate ?? 0) * exchangeRate;
    const creditRate = (dto.creditRate ?? 0) * exchangeRate;
    const debitCommission = calculateCommission(convertedAmount, debitRate);
    const creditCommission = calculateCommission(convertedAmount, creditRate);

    return this.prisma.transaction.create({
      data: {
        companyId: dto.companyId,
        date: dto.date ? new Date(dto.date) : new Date(),
        token: dto.token.trim(),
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
        remarks: dto.remarks?.trim() || null,
        status: dto.status ?? TransactionStatus.PENDING,
        createdById: userId,
      },
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
  }

  async findAll(companyId: string, status?: string, search?: string) {
    const normalizedStatus = status?.toUpperCase();
    const validStatus =
      normalizedStatus === 'APPROVED' ||
      normalizedStatus === 'PENDING' ||
      normalizedStatus === 'DELETED'
        ? (normalizedStatus as TransactionStatus)
        : undefined;

    const trimmedSearch = search?.trim();

    return this.prisma.transaction.findMany({
      where: {
        companyId,
        ...(validStatus
          ? { status: validStatus }
          : { status: { not: TransactionStatus.DELETED } }),
        ...(trimmedSearch
          ? {
              OR: [
                { token: { contains: trimmedSearch, mode: 'insensitive' } },
                { remarks: { contains: trimmedSearch, mode: 'insensitive' } },
                { debitAccount: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
                { creditAccount: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
  }

  async update(id: string, dto: UpdateTransactionDto) {
    const existing = await this.prisma.transaction.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Transaction not found');
    }

    const nextAmount = dto.amount ?? Number(existing.amount);
    if (nextAmount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    const nextDebitAccountId = dto.debitAccountId ?? existing.debitAccountId;
    const nextCreditAccountId = dto.creditAccountId ?? existing.creditAccountId;
    if (nextDebitAccountId === nextCreditAccountId) {
      throw new BadRequestException('Debit and Credit accounts must be different');
    }

    const nextCurrency =
      dto.currency !== undefined
        ? dto.currency.trim().toUpperCase() || 'INR'
        : existing.currency;
    const nextExchangeRate =
      nextCurrency === 'INR'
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
    const creditCommission = calculateCommission(convertedAmount, nextCreditRate);

    return this.prisma.transaction.update({
      where: { id },
      data: {
        ...(dto.date !== undefined ? { date: new Date(dto.date) } : {}),
        ...(dto.token !== undefined ? { token: dto.token.trim() } : {}),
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
          ? { remarks: dto.remarks?.trim() || null }
          : {}),
      },
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
  }

  async updateStatus(id: string, status: TransactionStatus) {
    const existing = await this.prisma.transaction.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Transaction not found');
    }

    return this.prisma.transaction.update({
      where: { id },
      data: { status },
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, username: true } },
      },
    });
  }
}
