import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BalanceType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(companyId?: string, search?: string) {
    if (companyId) {
      await this.ensureBrokerageAccount(companyId);
    }
    const trimmed = search?.trim();
    return this.prisma.account.findMany({
      where: {
        isActive: true,
        ...(companyId ? { companyId } : {}),
        ...(trimmed
          ? {
              OR: [
                { code: { contains: trimmed, mode: 'insensitive' } },
                { name: { contains: trimmed, mode: 'insensitive' } },
                { alias: { contains: trimmed, mode: 'insensitive' } },
                { groupName: { contains: trimmed, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        alias: true,
        openingDate: true,
        openingBalance: true,
        openingBalanceType: true,
        groupName: true,
        commission: true,
        notes: true,
        isActive: true,
        companyId: true,
      },
    });
  }

  private async ensureBrokerageAccount(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true },
    });
    if (!company) return;

    const existing = await this.prisma.account.findFirst({
      where: {
        companyId,
        OR: [
          { name: { equals: 'BrokrageA/c', mode: 'insensitive' } },
          { name: { equals: 'BrokerageA/c', mode: 'insensitive' } },
          { groupName: { equals: 'Brokerage', mode: 'insensitive' } },
        ],
      },
    });
    if (existing) return;

    const { nextCode } = await this.getNextCode(companyId);
    const code1Taken = await this.prisma.account.findUnique({
      where: { companyId_code: { companyId, code: '1' } },
    });

    await this.prisma.account.create({
      data: {
        companyId,
        code: code1Taken ? nextCode : '1',
        name: 'BrokrageA/c',
        groupName: 'Brokerage',
        openingBalance: 0,
        openingBalanceType: BalanceType.DR,
      },
    });
  }

  async getNextCode(companyId: string) {
    if (!companyId) {
      throw new BadRequestException('companyId is required');
    }
    const accounts = await this.prisma.account.findMany({
      where: { companyId },
      select: { code: true },
    });
    let maxCode = 0;
    for (const acc of accounts) {
      const parsed = parseInt(acc.code, 10);
      if (!Number.isNaN(parsed) && parsed > maxCode) {
        maxCode = parsed;
      }
    }
    return { nextCode: String(maxCode + 1) };
  }

  async create(dto: CreateAccountDto) {
    const existing = await this.prisma.account.findUnique({
      where: {
        companyId_code: { companyId: dto.companyId, code: dto.code.trim() },
      },
    });
    if (existing) {
      throw new ConflictException(
        `Account code "${dto.code}" already exists in this company`,
      );
    }

    return this.prisma.account.create({
      data: {
        companyId: dto.companyId,
        code: dto.code.trim(),
        name: dto.name.trim(),
        alias: dto.alias?.trim() || null,
        openingDate: dto.openingDate ? new Date(dto.openingDate) : new Date(),
        openingBalance: dto.openingBalance ?? 0,
        openingBalanceType: dto.openingBalanceType ?? BalanceType.DR,
        groupName: dto.groupName.trim(),
        commission: dto.commission ?? 0,
        notes: dto.notes?.trim() || null,
        isActive: dto.isActive ?? true,
      },
    });
  }

  async update(id: string, dto: UpdateAccountDto) {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Account not found');
    }

    if (dto.code && dto.code.trim() !== existing.code) {
      const codeConflict = await this.prisma.account.findUnique({
        where: {
          companyId_code: {
            companyId: existing.companyId,
            code: dto.code.trim(),
          },
        },
      });
      if (codeConflict) {
        throw new ConflictException(
          `Account code "${dto.code}" already exists in this company`,
        );
      }
    }

    return this.prisma.account.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.alias !== undefined ? { alias: dto.alias?.trim() || null } : {}),
        ...(dto.openingDate !== undefined
          ? { openingDate: new Date(dto.openingDate) }
          : {}),
        ...(dto.openingBalance !== undefined
          ? { openingBalance: dto.openingBalance }
          : {}),
        ...(dto.openingBalanceType !== undefined
          ? { openingBalanceType: dto.openingBalanceType }
          : {}),
        ...(dto.groupName !== undefined
          ? { groupName: dto.groupName.trim() }
          : {}),
        ...(dto.commission !== undefined ? { commission: dto.commission } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Account not found');
    }

    const txCount = await this.prisma.transaction.count({
      where: {
        OR: [{ debitAccountId: id }, { creditAccountId: id }],
      },
    });

    if (txCount > 0) {
      return this.prisma.account.update({
        where: { id },
        data: { isActive: false },
      });
    }

    return this.prisma.account.delete({ where: { id } });
  }
}
