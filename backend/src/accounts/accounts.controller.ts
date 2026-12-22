import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.guard';
import { AdminRoleGuard } from '../auth/roles.guard';
import { CompanyAccessService } from '../common/company-access.service';
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

@UseGuards(JwtAuthGuard)
@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly companyAccess: CompanyAccessService,
  ) {}

  @Get()
  async findAll(
    @Req() req: AuthenticatedRequest,
    @Query('companyId') companyId?: string,
    @Query('search') search?: string,
  ) {
    await this.companyAccess.assertCompanyAccess(req.user.sub, companyId);
    return this.accountsService.findAll(companyId, search);
  }

  @UseGuards(AdminRoleGuard)
  @Get('next-code')
  async getNextCode(
    @Req() req: AuthenticatedRequest,
    @Query('companyId') companyId: string,
  ) {
    await this.companyAccess.assertCompanyAccess(req.user.sub, companyId);
    return this.accountsService.getNextCode(companyId);
  }

  @UseGuards(AdminRoleGuard)
  @Post()
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateAccountDto,
  ) {
    await this.companyAccess.assertCompanyAccess(req.user.sub, dto.companyId);
    return this.accountsService.create(dto);
  }

  @UseGuards(AdminRoleGuard)
  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.accountsService.update(id, dto, req.user.sub);
  }

  @UseGuards(AdminRoleGuard)
  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.accountsService.remove(id, req.user.sub);
  }
}
