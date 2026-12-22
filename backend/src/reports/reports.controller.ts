import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.guard';
import { CompanyAccessService } from '../common/company-access.service';
import { ReportsService } from './reports.service';

@UseGuards(JwtAuthGuard)
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly companyAccess: CompanyAccessService,
  ) {}

  @Get('ledger')
  async getLedger(
    @Req() req: AuthenticatedRequest,
    @Query('companyId') companyId: string,
    @Query('accountId') accountId: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    await this.companyAccess.assertCompanyAccess(req.user.sub, companyId);
    return this.reportsService.getLedger(companyId, accountId, fromDate, toDate);
  }

  @Get('stocks')
  async getStocks(
    @Req() req: AuthenticatedRequest,
    @Query('companyId') companyId: string,
    @Query('currency') currency?: string,
  ) {
    await this.companyAccess.assertCompanyAccess(req.user.sub, companyId);
    return this.reportsService.getStocks(companyId, currency);
  }
}
