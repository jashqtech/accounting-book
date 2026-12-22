import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

@Injectable()
export class EncryptionService {
  private readonly key: Buffer;

  constructor() {
    const secret =
      process.env.ENCRYPTION_KEY ||
      process.env.JWT_SECRET ||
      'accounting-book-dev-secret';
    this.key = createHash('sha256').update(secret).digest();
  }

  encrypt(value: string): string;
  encrypt(value: null | undefined): null | undefined;
  encrypt(value: string | null | undefined): string | null | undefined;
  encrypt(value: string | null | undefined): string | null | undefined {
    if (value === null || value === undefined || value === '') {
      return value;
    }
    if (value.startsWith(ENCRYPTED_PREFIX)) {
      return value;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    return `${ENCRYPTED_PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decrypt(value: string | null | undefined): string | null | undefined {
    if (value === null || value === undefined || !value.startsWith(ENCRYPTED_PREFIX)) {
      return value;
    }
    try {
      const payload = value.slice(ENCRYPTED_PREFIX.length);
      const [ivB64, tagB64, dataB64] = payload.split(':');
      if (!ivB64 || !tagB64 || !dataB64) return value;

      const iv = Buffer.from(ivB64, 'base64');
      const authTag = Buffer.from(tagB64, 'base64');
      const encrypted = Buffer.from(dataB64, 'base64');

      const decipher = createDecipheriv(ALGORITHM, this.key, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([
        decipher.update(encrypted),
        decipher.final(),
      ]);
      return decrypted.toString('utf8');
    } catch {
      return value;
    }
  }

  decryptAccount<
    T extends {
      name?: string | null;
      alias?: string | null;
      groupName?: string | null;
      notes?: string | null;
    },
  >(account: T): T {
    return {
      ...account,
      ...(account.name !== undefined ? { name: this.decrypt(account.name) ?? account.name } : {}),
      ...(account.alias !== undefined ? { alias: this.decrypt(account.alias) } : {}),
      ...(account.groupName !== undefined ? { groupName: this.decrypt(account.groupName) } : {}),
      ...(account.notes !== undefined ? { notes: this.decrypt(account.notes) } : {}),
    };
  }

  decryptTransactionText<
    T extends {
      token?: string | null;
      remarks?: string | null;
      debitRemark?: string | null;
      creditRemark?: string | null;
    },
  >(tx: T): T {
    return {
      ...tx,
      ...(tx.token !== undefined
        ? { token: this.decrypt(tx.token) ?? tx.token }
        : {}),
      ...(tx.remarks !== undefined ? { remarks: this.decrypt(tx.remarks) } : {}),
      ...(tx.debitRemark !== undefined
        ? { debitRemark: this.decrypt(tx.debitRemark) }
        : {}),
      ...(tx.creditRemark !== undefined
        ? { creditRemark: this.decrypt(tx.creditRemark) }
        : {}),
    };
  }
}
