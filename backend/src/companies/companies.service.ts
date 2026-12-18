import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.company.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, isActive: true },
    });
  }

  async create(name: string) {
    const trimmed = name.trim();
    const existing = await this.prisma.company.findFirst({
      where: { name: { equals: trimmed, mode: 'insensitive' } },
    });
    if (existing) {
      throw new ConflictException(`Company "${trimmed}" already exists`);
    }

    const company = await this.prisma.company.create({
      data: { name: trimmed },
    });

    // Create default BrokrageA/c for the new company
    await this.prisma.account.create({
      data: {
        companyId: company.id,
        code: '1',
        name: 'BrokrageA/c',
        groupName: 'Brokerage',
        openingBalance: 0,
        openingBalanceType: 'DR',
      },
    });

    // Automatically assign all ADMIN users to the new company
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    if (admins.length > 0) {
      await this.prisma.userCompany.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          companyId: company.id,
        })),
        skipDuplicates: true,
      });
    }

    return company;
  }
}
