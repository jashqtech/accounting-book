import { EncryptionService } from './encryption.service';

describe('EncryptionService', () => {
  let service: EncryptionService;

  beforeEach(() => {
    service = new EncryptionService();
  });

  it('encrypts and decrypts string values cleanly', () => {
    const plain = 'Cash Account A/c';
    const encrypted = service.encrypt(plain);

    expect(encrypted).toBeDefined();
    expect(encrypted).not.toBe(plain);
    expect(encrypted?.startsWith('enc:v1:')).toBe(true);
    expect(service.decrypt(encrypted)).toBe(plain);
  });

  it('returns null, undefined, and empty strings unchanged', () => {
    expect(service.encrypt(null)).toBeNull();
    expect(service.encrypt(undefined)).toBeUndefined();
    expect(service.encrypt('')).toBe('');
    expect(service.decrypt(null)).toBeNull();
    expect(service.decrypt(undefined)).toBeUndefined();
  });

  it('leaves legacy plaintext values readable during decrypt', () => {
    expect(service.decrypt('Legacy Plaintext')).toBe('Legacy Plaintext');
  });

  it('decrypts account and transaction objects safely', () => {
    const account = service.decryptAccount({
      name: service.encrypt('Client Ledger')!,
      alias: service.encrypt('CL')!,
      groupName: service.encrypt('Party Accounts')!,
      notes: null,
    });
    expect(account.name).toBe('Client Ledger');
    expect(account.alias).toBe('CL');
    expect(account.groupName).toBe('Party Accounts');
    expect(account.notes).toBeNull();

    const tx = service.decryptTransactionText({
      token: service.encrypt('TXN-999')!,
      remarks: service.encrypt('Settlement')!,
    });
    expect(tx.token).toBe('TXN-999');
    expect(tx.remarks).toBe('Settlement');
  });
});
