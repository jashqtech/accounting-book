import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CompanyAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async assertCompanyAccess(userId: string, companyId?: string): Promise<void> {
    if (!companyId) {
      throw new ForbiddenException('companyId is required');
    }

    const membership = await this.prisma.userCompany.findUnique({
      where: {
        userId_companyId: { userId, companyId },
      },
      include: {
        company: { select: { isActive: true } },
      },
    });

    if (!membership || !membership.company.isActive) {
      throw new ForbiddenException('You do not have access to this company');
    }
  }
}
