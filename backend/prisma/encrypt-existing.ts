import { PrismaClient } from '@prisma/client';
import { EncryptionService } from '../src/common/encryption.service';

const prisma = new PrismaClient();
const encryption = new EncryptionService();

async function main() {
  const accounts = await prisma.account.findMany();
  let updatedAccounts = 0;

  for (const acc of accounts) {
    const nextName = encryption.encrypt(acc.name) ?? acc.name;
    const nextAlias = encryption.encrypt(acc.alias) ?? null;
    const nextGroup = encryption.encrypt(acc.groupName) ?? acc.groupName;
    const nextNotes = encryption.encrypt(acc.notes) ?? null;

    if (
      nextName !== acc.name ||
      nextAlias !== acc.alias ||
      nextGroup !== acc.groupName ||
      nextNotes !== acc.notes
    ) {
      await prisma.account.update({
        where: { id: acc.id },
        data: {
          name: nextName,
          alias: nextAlias,
          groupName: nextGroup,
          notes: nextNotes,
        },
      });
      updatedAccounts++;
    }
  }

  const transactions = await prisma.transaction.findMany();
  let updatedTx = 0;

  for (const tx of transactions) {
    const nextToken = encryption.encrypt(tx.token) ?? tx.token;
    const nextRemarks = encryption.encrypt(tx.remarks) ?? null;

    if (nextToken !== tx.token || nextRemarks !== tx.remarks) {
      await prisma.transaction.update({
        where: { id: tx.id },
        data: {
          token: nextToken,
          remarks: nextRemarks,
        },
      });
      updatedTx++;
    }
  }

  console.log(
    `Encryption migration complete: encrypted ${updatedAccounts}/${accounts.length} accounts and ${updatedTx}/${transactions.length} transactions.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
