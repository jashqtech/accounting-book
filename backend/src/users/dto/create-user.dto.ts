import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateUserDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  companyIds!: string[];

  @IsString()
  @IsNotEmpty()
  username!: string;

  @IsIn(['ADMIN', 'USER'])
  role!: 'ADMIN' | 'USER';

  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  @IsString()
  @IsNotEmpty()
  transactionPassword!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
