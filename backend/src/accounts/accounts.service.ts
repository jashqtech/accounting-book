import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BalanceType } from '@prisma/client';
import { isBrokerageAccount } from '../common/account-helpers';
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
        isOwnAccount: true,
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
    const existing = companyAccounts.some((acc) =>
      isBrokerageAccount(this.encryption.decryptAccount(acc)),
    );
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
    const trimmedCode = dto.code.trim();
    const trimmedName = dto.name.trim();
    const trimmedGroupName = dto.groupName.trim();
    const isOwnAccount = Boolean(dto.isOwnAccount);

    if (
      isOwnAccount &&
      isBrokerageAccount({ name: trimmedName, groupName: trimmedGroupName })
    ) {
      throw new BadRequestException(
        'Brokerage account cannot be marked as Own Account',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.account.findUnique({
        where: {
          companyId_code: { companyId: dto.companyId, code: trimmedCode },
        },
      });
      if (existing) {
        throw new ConflictException(
          `Account code "${dto.code}" already exists in this company`,
        );
      }

      if (isOwnAccount) {
        const existingOwn = await tx.account.findFirst({
          where: {
            companyId: dto.companyId,
            isOwnAccount: true,
            isActive: true,
          },
          select: { id: true, name: true },
        });
        if (existingOwn) {
          const ownName =
            this.encryption.decrypt(existingOwn.name) ?? existingOwn.name;
          throw new ConflictException(
            `An Own Account ("${ownName}") already exists in this company. Only one Own Account is allowed per company.`,
          );
        }
      }

      return tx.account.create({
        data: {
          companyId: dto.companyId,
          code: trimmedCode,
          name: this.encryption.encrypt(trimmedName) ?? trimmedName,
          alias: this.encryption.encrypt(dto.alias?.trim() || null) ?? null,
          openingDate: dto.openingDate ? new Date(dto.openingDate) : new Date(),
          openingBalance: dto.openingBalance ?? 0,
          openingBalanceType: dto.openingBalanceType ?? BalanceType.DR,
          groupName:
            this.encryption.encrypt(trimmedGroupName) ?? trimmedGroupName,
          commission: dto.commission ?? 0,
          notes: this.encryption.encrypt(dto.notes?.trim() || null) ?? null,
          isActive: dto.isActive ?? true,
          isOwnAccount,
        },
      });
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

    const decryptedExisting = this.encryption.decryptAccount(existing);
    const nextName =
      dto.name !== undefined ? dto.name.trim() : decryptedExisting.name;
    const nextGroupName =
      dto.groupName !== undefined
        ? dto.groupName.trim()
        : decryptedExisting.groupName;
    const nextIsActive =
      dto.isActive !== undefined ? dto.isActive : existing.isActive;
    const nextIsOwnAccount =
      nextIsActive === false
        ? false
        : dto.isOwnAccount !== undefined
          ? dto.isOwnAccount
          : existing.isOwnAccount;

    if (
      nextIsOwnAccount &&
      isBrokerageAccount({ name: nextName, groupName: nextGroupName })
    ) {
      throw new BadRequestException(
        'Brokerage account cannot be marked as Own Account',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.code && dto.code.trim() !== existing.code) {
        const codeConflict = await tx.account.findUnique({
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

      if (nextIsOwnAccount && nextIsActive) {
        const existingOwn = await tx.account.findFirst({
          where: {
            companyId: existing.companyId,
            isOwnAccount: true,
            isActive: true,
            id: { not: id },
          },
          select: { id: true, name: true },
        });
        if (existingOwn) {
          const ownName =
            this.encryption.decrypt(existingOwn.name) ?? existingOwn.name;
          throw new ConflictException(
            `An Own Account ("${ownName}") already exists in this company. Uncheck it first before assigning a new Own Account.`,
          );
        }
      }

      return tx.account.update({
        where: { id },
        data: {
          ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
          ...(dto.name !== undefined
            ? {
                name:
                  this.encryption.encrypt(dto.name.trim()) ?? dto.name.trim(),
              }
            : {}),
          ...(dto.alias !== undefined
            ? {
                alias:
                  this.encryption.encrypt(dto.alias?.trim() || null) ?? null,
              }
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
          ...(dto.commission !== undefined
            ? { commission: dto.commission }
            : {}),
          ...(dto.notes !== undefined
            ? {
                notes:
                  this.encryption.encrypt(dto.notes?.trim() || null) ?? null,
              }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.isOwnAccount !== undefined || dto.isActive === false
            ? { isOwnAccount: nextIsOwnAccount }
            : {}),
        },
      });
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
        data: { isActive: false, isOwnAccount: false },
      });
      return this.encryption.decryptAccount(updated);
    }

    const deleted = await this.prisma.account.delete({ where: { id } });
    return this.encryption.decryptAccount(deleted);
  }
}
