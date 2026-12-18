import { IsIn } from 'class-validator';

export class UpdateTransactionStatusDto {
  @IsIn(['APPROVED', 'PENDING', 'DELETED'])
  status!: 'APPROVED' | 'PENDING' | 'DELETED';
}
