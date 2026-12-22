import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BalanceType } from '@prisma/client';
import { CompanyAccessService } from '../common/company-access.service';
import { EncryptionService } from '../common/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly companyAccess: CompanyAccessService,
  ) {}

  async findAll(companyId?: string, search?: string) {
    if (companyId) {
      await this.ensureBrokerageAccount(companyId);
    }
    const trimmed = search?.trim().toLowerCase();
    const rows = await this.prisma.account.findMany({
      where: {
        isActive: true,
        ...(companyId ? { companyId } : {}),
      },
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

    const decrypted = rows.map((row) => this.encryption.decryptAccount(row));
    const filtered = trimmed
      ? decrypted.filter(
          (acc) =>
            acc.code.toLowerCase().includes(trimmed) ||
            acc.name.toLowerCase().includes(trimmed) ||
            (acc.alias?.toLowerCase().includes(trimmed) ?? false) ||
            acc.groupName.toLowerCase().includes(trimmed),
        )
      : decrypted;

    return filtered.sort((a, b) => a.name.localeCompare(b.name));
  }

  private async ensureBrokerageAccount(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true },
    });
    if (!company) return;

    const companyAccounts = await this.prisma.account.findMany({
      where: { companyId },
      select: { id: true, name: true, groupName: true },
    });
    const existing = companyAccounts.some((acc) => {
      const dec = this.encryption.decryptAccount(acc);
      const nameLower = dec.name.toLowerCase();
      const groupLower = (dec.groupName ?? '').toLowerCase();
      return (
        nameLower === 'brokragea/c' ||
        nameLower === 'brokeragea/c' ||
        groupLower === 'brokerage'
      );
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
        name: this.encryption.encrypt('BrokrageA/c') ?? 'BrokrageA/c',
        groupName: this.encryption.encrypt('Brokerage') ?? 'Brokerage',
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

    const created = await this.prisma.account.create({
      data: {
        companyId: dto.companyId,
        code: dto.code.trim(),
        name: this.encryption.encrypt(dto.name.trim()) ?? dto.name.trim(),
        alias: this.encryption.encrypt(dto.alias?.trim() || null) ?? null,
        openingDate: dto.openingDate ? new Date(dto.openingDate) : new Date(),
        openingBalance: dto.openingBalance ?? 0,
        openingBalanceType: dto.openingBalanceType ?? BalanceType.DR,
        groupName:
          this.encryption.encrypt(dto.groupName.trim()) ?? dto.groupName.trim(),
        commission: dto.commission ?? 0,
        notes: this.encryption.encrypt(dto.notes?.trim() || null) ?? null,
        isActive: dto.isActive ?? true,
      },
    });
    return this.encryption.decryptAccount(created);
  }

  async update(id: string, dto: UpdateAccountDto, userId?: string) {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Account not found');
    }
    if (userId) {
      await this.companyAccess.assertCompanyAccess(userId, existing.companyId);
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

    const updated = await this.prisma.account.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
        ...(dto.name !== undefined
          ? { name: this.encryption.encrypt(dto.name.trim()) ?? dto.name.trim() }
          : {}),
        ...(dto.alias !== undefined
          ? { alias: this.encryption.encrypt(dto.alias?.trim() || null) ?? null }
          : {}),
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
          ? {
              groupName:
                this.encryption.encrypt(dto.groupName.trim()) ??
                dto.groupName.trim(),
            }
          : {}),
        ...(dto.commission !== undefined ? { commission: dto.commission } : {}),
        ...(dto.notes !== undefined
          ? { notes: this.encryption.encrypt(dto.notes?.trim() || null) ?? null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    return this.encryption.decryptAccount(updated);
  }

  async remove(id: string, userId?: string) {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Account not found');
    }
    if (userId) {
      await this.companyAccess.assertCompanyAccess(userId, existing.companyId);
    }

    const txCount = await this.prisma.transaction.count({
      where: {
        OR: [{ debitAccountId: id }, { creditAccountId: id }],
      },
    });

    if (txCount > 0) {
      const updated = await this.prisma.account.update({
        where: { id },
        data: { isActive: false },
      });
      return this.encryption.decryptAccount(updated);
    }

    const deleted = await this.prisma.account.delete({ where: { id } });
    return this.encryption.decryptAccount(deleted);
  }
}
