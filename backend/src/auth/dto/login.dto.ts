import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  identifier!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  @IsIn(['USER', 'ADMIN'])
  loginType!: 'USER' | 'ADMIN';
}
