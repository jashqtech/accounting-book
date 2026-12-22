import { Type } from 'class-transformer';
import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class UpdateTransactionDto {
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  token?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  exchangeRate?: number;

  @IsOptional()
  @IsString()
  debitAccountId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  debitRate?: number;

  @IsOptional()
  @IsString()
  creditAccountId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  creditRate?: number;

  @IsOptional()
  @IsString()
  remarks?: string;
}
