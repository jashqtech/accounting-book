import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EncryptionService } from '../common/encryption.service';
import { PrismaService } from '../prisma/prisma.service';

export interface LedgerRow {
  id: string;
  tranId: string;
  date: string;
  particular: string;
  narration: string;
  brokerage: number;
  crAmount: number;
  drAmount: number;
  balance: number;
  balanceType: 'Dr' | 'Cr';
}

function isBrokerageAccount(account: { name: string; groupName: string }) {
  const nameLower = account.name.toLowerCase().replace(/\s+/g, '');
  return (
    nameLower === 'brokragea/c' ||
    nameLower === 'brokeragea/c' ||
    account.groupName.toLowerCase() === 'brokerage'
  );
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
  ) {}

  async getLedger(
    companyId: string,
    accountId: string,
    fromDate?: string,
    toDate?: string,
  ) {
    if (!companyId || !accountId) {
      throw new BadRequestException('companyId and accountId are required');
    }

    const rawAccount = await this.prisma.account.findFirst({
      where: { id: accountId, companyId },
    });
    if (!rawAccount) {
      throw new NotFoundException('Account not found for this company');
    }
    const account = this.encryption.decryptAccount(rawAccount);

    const from = fromDate ? new Date(`${fromDate}T00:00:00.000Z`) : undefined;
    const to = toDate ? new Date(`${toDate}T23:59:59.999Z`) : undefined;

    // Signed balance: positive = Dr, negative = Cr
    let openingSigned =
      account.openingBalanceType === 'DR'
        ? Number(account.openingBalance)
        : -Number(account.openingBalance);

    if (isBrokerageAccount(account)) {
      return this.getBrokerageLedger(
        account,
        companyId,
        openingSigned,
        from,
        to,
      );
    }

    if (from) {
      const priorTransactions = await this.prisma.transaction.findMany({
        where: {
          companyId,
          status: 'APPROVED',
          date: { lt: from },
          OR: [{ debitAccountId: accountId }, { creditAccountId: accountId }],
        },
      });

      for (const tx of priorTransactions) {
        const baseAmount =
          Number(tx.convertedAmount) > 0
            ? Number(tx.convertedAmount)
            : Number(tx.amount);
        if (tx.debitAccountId === accountId) {
          const netDr = baseAmount - Number(tx.debitCommission);
          openingSigned += netDr;
        }
        if (tx.creditAccountId === accountId) {
          const netCr = baseAmount + Number(tx.creditCommission);
          openingSigned -= netCr;
        }
      }
    }

    const rangeTransactions = await this.prisma.transaction.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        ...(from || to
          ? {
              date: {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {}),
              },
            }
          : {}),
        OR: [{ debitAccountId: accountId }, { creditAccountId: accountId }],
      },
      orderBy: [{ createdAt: 'asc' }],
      include: {
        debitAccount: { select: { name: true } },
        creditAccount: { select: { name: true } },
      },
    });

    let runningSigned = openingSigned;
    let totalBrokerage = 0;
    let totalCr = 0;
    let totalDr = 0;

    const rows: LedgerRow[] = [];

    for (const rawTx of rangeTransactions) {
      const tx = this.encryption.decryptTransactionText(rawTx);
      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;

      if (tx.debitAccountId === accountId) {
        const baseAmount =
          Number(tx.convertedAmount) > 0
            ? Number(tx.convertedAmount)
            : Number(tx.amount);
        const commission = Number(tx.debitCommission);
        const drAmount = Number((baseAmount - commission).toFixed(3));

        runningSigned += drAmount;
        totalDr += drAmount;

        rows.push({
          id: `${tx.id}-dr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: 0,
          drAmount,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });
      }

      if (tx.creditAccountId === accountId) {
        const baseAmount =
          Number(tx.convertedAmount) > 0
            ? Number(tx.convertedAmount)
            : Number(tx.amount);
        const commission = Number(tx.creditCommission);
        const crAmount = Number((baseAmount + commission).toFixed(3));

        runningSigned -= crAmount;
        totalCr += crAmount;

        rows.push({
          id: `${tx.id}-cr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount,
          drAmount: 0,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });
      }
    }

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
      },
      openingBalance: {
        amount: Math.abs(Number(openingSigned.toFixed(3))),
        type: openingSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
      rows,
      totals: {
        brokerage: Number(totalBrokerage.toFixed(3)),
        crAmount: Number(totalCr.toFixed(3)),
        drAmount: Number(totalDr.toFixed(3)),
        balance: Math.abs(Number(runningSigned.toFixed(3))),
        balanceType: runningSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
    };
  }

  private async getBrokerageLedger(
    account: { id: string; code: string; name: string },
    companyId: string,
    openingSigned: number,
    from?: Date,
    to?: Date,
  ) {
    if (from) {
      const priorTransactions = await this.prisma.transaction.findMany({
        where: {
          companyId,
          status: 'APPROVED',
          date: { lt: from },
          OR: [
            { debitCommission: { not: 0 } },
            { creditCommission: { not: 0 } },
          ],
        },
      });

      for (const tx of priorTransactions) {
        const dComm = Number(tx.debitCommission);
        const cComm = Number(tx.creditCommission);
        openingSigned += dComm;
        openingSigned -= cComm;
      }
    }

    const rangeTransactions = await this.prisma.transaction.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        ...(from || to
          ? {
              date: {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {}),
              },
            }
          : {}),
        OR: [{ debitCommission: { not: 0 } }, { creditCommission: { not: 0 } }],
      },
      orderBy: [{ createdAt: 'asc' }],
    });

    let runningSigned = openingSigned;
    let totalCr = 0;
    let totalDr = 0;
    const rows: LedgerRow[] = [];

    for (const rawTx of rangeTransactions) {
      const tx = this.encryption.decryptTransactionText(rawTx);
      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;
      const dComm = Number(tx.debitCommission);
      const cComm = Number(tx.creditCommission);

      if (dComm !== 0 || cComm !== 0) {
        // Debit commission: positive -> Dr Amount, negative -> Cr Amount
        const dIsDr = dComm >= 0;
        const absDVal = Math.abs(Number(dComm.toFixed(3)));
        if (dIsDr) {
          runningSigned += absDVal;
          totalDr += absDVal;
        } else {
          runningSigned -= absDVal;
          totalCr += absDVal;
        }
        rows.push({
          id: `${tx.id}-b-dr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: dIsDr ? 0 : absDVal,
          drAmount: dIsDr ? absDVal : 0,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });

        // Credit commission: positive -> Cr Amount, negative -> Dr Amount
        const cIsCr = cComm >= 0;
        const absCVal = Math.abs(Number(cComm.toFixed(3)));
        if (cIsCr) {
          runningSigned -= absCVal;
          totalCr += absCVal;
        } else {
          runningSigned += absCVal;
          totalDr += absCVal;
        }
        rows.push({
          id: `${tx.id}-b-cr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: cIsCr ? absCVal : 0,
          drAmount: cIsCr ? 0 : absCVal,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });
      }
    }

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
      },
      openingBalance: {
        amount: Math.abs(Number(openingSigned.toFixed(3))),
        type: openingSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
      rows,
      totals: {
        brokerage: 0,
        crAmount: Number(totalCr.toFixed(3)),
        drAmount: Number(totalDr.toFixed(3)),
        balance: Math.abs(Number(runningSigned.toFixed(3))),
        balanceType: runningSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
    };
  }

  async getStocks(companyId: string, currency?: string) {
    if (!companyId) {
      throw new BadRequestException('companyId is required');
    }

    const normalizedCurrency =
      currency && currency.toUpperCase() !== 'ALL'
        ? currency.trim().toUpperCase()
        : undefined;

    const transactions = await this.prisma.transaction.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        ...(normalizedCurrency ? { currency: normalizedCurrency } : {}),
      },
      orderBy: [{ createdAt: 'asc' }],
    });

    let runningSigned = 0;
    let totalCr = 0;
    let totalDr = 0;
    const rows: Array<{
      id: string;
      tranId: string;
      date: string;
      particular: string;
      narration: string;
      currency: string;
      crAmount: number;
      drAmount: number;
      balance: number;
      balanceType: 'Dr' | 'Cr';
    }> = [];

    for (const rawTx of transactions) {
      const tx = this.encryption.decryptTransactionText(rawTx);
      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;
      // Specific currency shows original amount; ALL shows convertedAmount (INR)
      const baseAmount = normalizedCurrency
        ? Number(tx.amount)
        : Number(tx.convertedAmount) > 0
          ? Number(tx.convertedAmount)
          : Number(tx.amount);
      const dComm = Number(tx.debitCommission);
      const cComm = Number(tx.creditCommission);

      const drAmount = Number((baseAmount - dComm).toFixed(3));
      runningSigned += drAmount;
      totalDr += drAmount;
      rows.push({
        id: `${tx.id}-s-dr`,
        tranId: shortTranId,
        date: tx.date.toISOString(),
        particular: 'Transaction',
        narration,
        currency: tx.currency,
        crAmount: 0,
        drAmount,
        balance: Math.abs(Number(runningSigned.toFixed(3))),
        balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
      });

      const crAmount = Number((baseAmount + cComm).toFixed(3));
      runningSigned -= crAmount;
      totalCr += crAmount;
      rows.push({
        id: `${tx.id}-s-cr`,
        tranId: shortTranId,
        date: tx.date.toISOString(),
        particular: 'Transaction',
        narration,
        currency: tx.currency,
        crAmount,
        drAmount: 0,
        balance: Math.abs(Number(runningSigned.toFixed(3))),
        balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
      });
    }

    return {
      currency: normalizedCurrency ?? 'ALL',
      rows,
      totals: {
        crAmount: Number(totalCr.toFixed(3)),
        drAmount: Number(totalDr.toFixed(3)),
        balance: Math.abs(Number(runningSigned.toFixed(3))),
        balanceType: runningSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
    };
  }
}
