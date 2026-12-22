import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // Transactions reference Account via non-cascading foreign keys,
  // so transactions must be deleted before accounts.
  const deletedTx = await prisma.transaction.deleteMany({});
  const deletedAccounts = await prisma.account.deleteMany({});

  console.log(
    `Cleared ${deletedTx.count} transactions and ${deletedAccounts.count} accounts. Users and companies were preserved.`,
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
