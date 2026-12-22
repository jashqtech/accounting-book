import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateTransactionDto {
  @IsString()
  @IsNotEmpty()
  companyId!: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsString()
  @IsNotEmpty()
  token!: string;

  @Type(() => Number)
  @IsNumber()
  amount!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  exchangeRate?: number;

  @IsString()
  @IsNotEmpty()
  debitAccountId!: string;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  debitRate?: number;

  @IsString()
  @IsNotEmpty()
  creditAccountId!: string;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  creditRate?: number;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsIn(['APPROVED', 'PENDING'])
  status?: 'APPROVED' | 'PENDING';
}
