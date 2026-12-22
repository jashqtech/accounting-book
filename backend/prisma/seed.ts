import { BalanceType, PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { EncryptionService } from '../src/common/encryption.service';

const prisma = new PrismaClient();
const encryption = new EncryptionService();

async function main() {
  const shivtom = await prisma.company.upsert({
    where: { name: 'SHIVTOM' },
    update: {},
    create: { name: 'SHIVTOM' },
  });

  const suraj = await prisma.company.upsert({
    where: { name: 'Suraj' },
    update: {},
    create: { name: 'Suraj' },
  });

  const adminHash = await bcrypt.hash('admin123', 10);
  const userHash = await bcrypt.hash('user123', 10);

  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      username: 'admin',
      email: 'admin@accbooks.local',
      passwordHash: adminHash,
      transactionPasswordHash: adminHash,
      role: UserRole.ADMIN,
      isActive: true,
    },
  });

  const testAdmin = await prisma.user.upsert({
    where: { username: 'testadmin' },
    update: {},
    create: {
      username: 'testadmin',
      email: 'testadmin@accbooks.local',
      passwordHash: adminHash,
      transactionPasswordHash: adminHash,
      role: UserRole.ADMIN,
      isActive: true,
    },
  });

  const sampleUser = await prisma.user.upsert({
    where: { username: 'SAM102030' },
    update: {},
    create: {
      username: 'SAM102030',
      email: 'sam@accbooks.local',
      passwordHash: userHash,
      transactionPasswordHash: userHash,
      role: UserRole.USER,
      isActive: true,
    },
  });

  for (const user of [admin, testAdmin, sampleUser]) {
    for (const company of [shivtom, suraj]) {
      await prisma.userCompany.upsert({
        where: {
          userId_companyId: { userId: user.id, companyId: company.id },
        },
        update: {},
        create: { userId: user.id, companyId: company.id },
      });
    }
  }

  const sampleAccounts = [
    { code: '1', name: 'BrokrageA/c', groupName: 'Brokerage', openingBalance: 0, openingBalanceType: BalanceType.DR },
    { code: '83', name: 'KOLKATTA', groupName: 'Cash Accounts', openingBalance: 2464.5, openingBalanceType: BalanceType.DR },
    { code: '295', name: '- SURAJ -', groupName: 'Bank Accounts', openingBalance: 0, openingBalanceType: BalanceType.DR },
    { code: '301', name: 'TEST', groupName: 'Cash Accounts', openingBalance: 0, openingBalanceType: BalanceType.DR },
    { code: '302', name: 'TEST01', groupName: 'Cash Accounts', openingBalance: 0, openingBalanceType: BalanceType.CR },
    { code: '303', name: 'SHREERAM 2026', groupName: 'Bank Accounts', openingBalance: 0, openingBalanceType: BalanceType.CR },
  ];

  for (const company of [shivtom, suraj]) {
    for (const acc of sampleAccounts) {
      const encryptedName = encryption.encrypt(acc.name) ?? acc.name;
      const encryptedGroup = encryption.encrypt(acc.groupName) ?? acc.groupName;
      await prisma.account.upsert({
        where: {
          companyId_code: { companyId: company.id, code: acc.code },
        },
        update: {
          name: encryptedName,
          groupName: encryptedGroup,
        },
        create: {
          companyId: company.id,
          code: acc.code,
          name: encryptedName,
          groupName: encryptedGroup,
          openingBalance: acc.openingBalance,
          openingBalanceType: acc.openingBalanceType,
        },
      });
    }
  }

  console.log('Seed completed: admin (admin/admin123), testadmin (testadmin/admin123), user (SAM102030/user123)');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
