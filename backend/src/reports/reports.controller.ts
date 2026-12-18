import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { ReportsService } from './reports.service';

@UseGuards(JwtAuthGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('ledger')
  getLedger(
    @Query('companyId') companyId: string,
    @Query('accountId') accountId: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.reportsService.getLedger(companyId, accountId, fromDate, toDate);
  }

  @Get('stocks')
  getStocks(
    @Query('companyId') companyId: string,
    @Query('currency') currency?: string,
  ) {
    return this.reportsService.getStocks(companyId, currency);
  }
}
