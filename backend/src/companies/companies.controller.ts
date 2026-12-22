import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/auth.guard';
import { AdminRoleGuard } from '../auth/roles.guard';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto } from './dto/create-company.dto';

@UseGuards(JwtAuthGuard)
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Get()
  findAll(@Req() req: Request & { user?: { sub?: string; id?: string } }) {
    const userId = req.user?.sub ?? req.user?.id;
    return this.companiesService.findAll(userId);
  }

  @UseGuards(AdminRoleGuard)
  @Post()
  create(@Body() dto: CreateCompanyDto) {
    return this.companiesService.create(dto.name);
  }
}
