import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateAccountDto {
  @IsString()
  @IsNotEmpty()
  companyId!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  alias?: string;

  @IsOptional()
  @IsDateString()
  openingDate?: string;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  openingBalance?: number;

  @IsIn(['DR', 'CR'])
  @IsOptional()
  openingBalanceType?: 'DR' | 'CR';

  @IsString()
  @IsNotEmpty()
  groupName!: string;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  commission?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isOwnAccount?: boolean;
}
