import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const targetName = process.argv[2]?.trim();
  if (!targetName) {
    console.error('Usage: npx ts-node prisma/delete-company.ts <COMPANY_NAME>');
    process.exit(1);
  }

  const company = await prisma.company.findFirst({
    where: { name: { equals: targetName, mode: 'insensitive' } },
  });

  if (!company) {
    console.error(`Company "${targetName}" not found.`);
    process.exit(1);
  }

  const result = await prisma.$transaction(async (tx) => {
    const deletedTx = await tx.transaction.deleteMany({
      where: { companyId: company.id },
    });
    const deletedAccounts = await tx.account.deleteMany({
      where: { companyId: company.id },
    });
    await tx.company.delete({
      where: { id: company.id },
    });
    return {
      transactions: deletedTx.count,
      accounts: deletedAccounts.count,
    };
  });

  console.log(
    `Deleted company "${company.name}" (${company.id}), along with ${result.transactions} transactions and ${result.accounts} accounts.`,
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
