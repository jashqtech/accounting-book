import { Global, Module } from '@nestjs/common';
import { CompanyAccessService } from './company-access.service';
import { EncryptionService } from './encryption.service';

@Global()
@Module({
  providers: [EncryptionService, CompanyAccessService],
  exports: [EncryptionService, CompanyAccessService],
})
export class EncryptionModule {}
