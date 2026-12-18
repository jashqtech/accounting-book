import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
  constructor(private readonly prisma: PrismaService) {}

  async getLedger(
    companyId: string,
    accountId: string,
    fromDate?: string,
    toDate?: string,
  ) {
    if (!companyId || !accountId) {
      throw new BadRequestException('companyId and accountId are required');
    }

    const account = await this.prisma.account.findFirst({
      where: { id: accountId, companyId },
    });
    if (!account) {
      throw new NotFoundException('Account not found for this company');
    }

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
        if (tx.debitAccountId === accountId) {
          const netDr = Number(tx.amount) - Number(tx.debitCommission);
          openingSigned += netDr;
        }
        if (tx.creditAccountId === accountId) {
          const netCr = Number(tx.amount) + Number(tx.creditCommission);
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
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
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

    for (const tx of rangeTransactions) {
      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;

      if (tx.debitAccountId === accountId) {
        const baseAmount = Number(tx.amount);
        const commission = Number(tx.debitCommission);

        runningSigned += baseAmount;
        totalDr += baseAmount;

        rows.push({
          id: `${tx.id}-dr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: 0,
          drAmount: baseAmount,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });

        if (commission !== 0) {
          // Positive debit commission reduces Dr balance (Cr row); negative increases Dr balance (Dr row)
          const absComm = Math.abs(Number(commission.toFixed(3)));
          const isCr = commission > 0;
          if (isCr) {
            runningSigned -= absComm;
            totalCr += absComm;
          } else {
            runningSigned += absComm;
            totalDr += absComm;
          }

          rows.push({
            id: `${tx.id}-dr-comm`,
            tranId: shortTranId,
            date: tx.date.toISOString(),
            particular: 'Transaction',
            narration,
            brokerage: 0,
            crAmount: isCr ? absComm : 0,
            drAmount: isCr ? 0 : absComm,
            balance: Math.abs(Number(runningSigned.toFixed(3))),
            balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
          });
        }
      }

      if (tx.creditAccountId === accountId) {
        const baseAmount = Number(tx.amount);
        const commission = Number(tx.creditCommission);

        runningSigned -= baseAmount;
        totalCr += baseAmount;

        rows.push({
          id: `${tx.id}-cr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: baseAmount,
          drAmount: 0,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });

        if (commission !== 0) {
          // Positive credit commission adds to Cr balance (Cr row); negative reduces Cr balance (Dr row)
          const absComm = Math.abs(Number(commission.toFixed(3)));
          const isCr = commission > 0;
          if (isCr) {
            runningSigned -= absComm;
            totalCr += absComm;
          } else {
            runningSigned += absComm;
            totalDr += absComm;
          }

          rows.push({
            id: `${tx.id}-cr-comm`,
            tranId: shortTranId,
            date: tx.date.toISOString(),
            particular: 'Transaction',
            narration,
            brokerage: 0,
            crAmount: isCr ? absComm : 0,
            drAmount: isCr ? 0 : absComm,
            balance: Math.abs(Number(runningSigned.toFixed(3))),
            balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
          });
        }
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
        if (dComm < 0) openingSigned += Math.abs(dComm);
        else if (dComm > 0) openingSigned -= dComm;
        if (cComm < 0) openingSigned += Math.abs(cComm);
        else if (cComm > 0) openingSigned -= cComm;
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
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });

    let runningSigned = openingSigned;
    let totalCr = 0;
    let totalDr = 0;
    const rows: LedgerRow[] = [];

    for (const tx of rangeTransactions) {
      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;
      const dComm = Number(tx.debitCommission);
      const cComm = Number(tx.creditCommission);

      if (dComm !== 0) {
        const isDr = dComm < 0;
        const absVal = Math.abs(Number(dComm.toFixed(3)));
        if (isDr) {
          runningSigned += absVal;
          totalDr += absVal;
        } else {
          runningSigned -= absVal;
          totalCr += absVal;
        }
        rows.push({
          id: `${tx.id}-b-dr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: isDr ? 0 : absVal,
          drAmount: isDr ? absVal : 0,
          balance: Math.abs(Number(runningSigned.toFixed(3))),
          balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
        });
      }

      if (cComm !== 0) {
        const isDr = cComm < 0;
        const absVal = Math.abs(Number(cComm.toFixed(3)));
        if (isDr) {
          runningSigned += absVal;
          totalDr += absVal;
        } else {
          runningSigned -= absVal;
          totalCr += absVal;
        }
        rows.push({
          id: `${tx.id}-b-cr`,
          tranId: shortTranId,
          date: tx.date.toISOString(),
          particular: 'Transaction',
          narration,
          brokerage: 0,
          crAmount: isDr ? 0 : absVal,
          drAmount: isDr ? absVal : 0,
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
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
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

    for (const tx of transactions) {
      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;
      const baseAmount = Number(tx.amount);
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
