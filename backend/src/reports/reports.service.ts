import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isBrokerageAccount } from '../common/account-helpers';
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

export interface StockRow {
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
}

export interface CurrencyStockSummary {
  currency: string;
  balance: number;
  balanceType: 'Dr' | 'Cr';
  totalDr: number;
  totalCr: number;
  transactionCount: number;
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
            { debitAccountId: account.id },
            { creditAccountId: account.id },
          ],
        },
      });

      for (const tx of priorTransactions) {
        const baseAmount =
          Number(tx.convertedAmount) > 0
            ? Number(tx.convertedAmount)
            : Number(tx.amount);
        const dComm = Number(tx.debitCommission);
        const cComm = Number(tx.creditCommission);
        if (tx.debitAccountId === account.id) {
          openingSigned += baseAmount - dComm;
        }
        if (tx.creditAccountId === account.id) {
          openingSigned -= baseAmount + cComm;
        }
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
        OR: [
          { debitCommission: { not: 0 } },
          { creditCommission: { not: 0 } },
          { debitAccountId: account.id },
          { creditAccountId: account.id },
        ],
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
      const baseAmount =
        Number(tx.convertedAmount) > 0
          ? Number(tx.convertedAmount)
          : Number(tx.amount);
      const dComm = Number(tx.debitCommission);
      const cComm = Number(tx.creditCommission);

      if (tx.debitAccountId === account.id) {
        const drAmount = Number((baseAmount - dComm).toFixed(3));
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

      if (tx.creditAccountId === account.id) {
        const crAmount = Number((baseAmount + cComm).toFixed(3));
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

  private computeOwnAccountAmounts(
    tx: {
      amount: unknown;
      convertedAmount: unknown;
      exchangeRate: unknown;
      debitAccountId: string;
      creditAccountId: string;
      debitCommission: unknown;
      creditCommission: unknown;
    },
    ownAccountId: string,
    useNativeCurrency: boolean,
  ): { isDebit: boolean; drAmount: number; crAmount: number } {
    const txAmount = Number(tx.amount);
    const exchangeRate =
      Number(tx.exchangeRate) > 0 ? Number(tx.exchangeRate) : 1;
    const inrBaseAmount =
      Number(tx.convertedAmount) > 0
        ? Number(tx.convertedAmount)
        : Number((txAmount * exchangeRate).toFixed(3));
    const dCommInr = Number(tx.debitCommission);
    const cCommInr = Number(tx.creditCommission);

    const baseAmount = useNativeCurrency ? txAmount : inrBaseAmount;
    const dComm = useNativeCurrency ? dCommInr / exchangeRate : dCommInr;
    const cComm = useNativeCurrency ? cCommInr / exchangeRate : cCommInr;

    if (tx.debitAccountId === ownAccountId) {
      return {
        isDebit: true,
        drAmount: Number((baseAmount - dComm).toFixed(3)),
        crAmount: 0,
      };
    }

    return {
      isDebit: false,
      drAmount: 0,
      crAmount: Number((baseAmount + cComm).toFixed(3)),
    };
  }

  async getStocks(companyId: string, currency?: string) {
    if (!companyId) {
      throw new BadRequestException('companyId is required');
    }

    const normalizedCurrency =
      currency && currency.trim().toUpperCase() !== 'ALL'
        ? currency.trim().toUpperCase()
        : undefined;

    const rawOwnAccount = await this.prisma.account.findFirst({
      where: { companyId, isOwnAccount: true, isActive: true },
    });

    if (!rawOwnAccount) {
      return {
        currency: normalizedCurrency ?? 'ALL',
        ownAccount: null,
        openingBalance: { amount: 0, type: 'Dr' as const },
        rows: [] as StockRow[],
        currencySummaries: [] as CurrencyStockSummary[],
        totals: {
          crAmount: 0,
          drAmount: 0,
          balance: 0,
          balanceType: 'Dr' as const,
        },
      };
    }

    const ownAccount = this.encryption.decryptAccount(rawOwnAccount);
    const accountOpeningSigned =
      ownAccount.openingBalanceType === 'DR'
        ? Number(ownAccount.openingBalance)
        : -Number(ownAccount.openingBalance);

    // Account opening balance is denominated in AED, so it applies to AED and ALL (AED-equivalent) views.
    const openingSigned =
      !normalizedCurrency || normalizedCurrency === 'AED'
        ? accountOpeningSigned
        : 0;

    const rawTransactions = await this.prisma.transaction.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        OR: [
          { debitAccountId: ownAccount.id },
          { creditAccountId: ownAccount.id },
        ],
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      include: {
        debitAccount: { select: { id: true, code: true, name: true } },
        creditAccount: { select: { id: true, code: true, name: true } },
      },
    });

    const currencyMap = new Map<
      string,
      { signed: number; totalDr: number; totalCr: number; count: number }
    >();
    if (accountOpeningSigned !== 0) {
      currencyMap.set('AED', {
        signed: accountOpeningSigned,
        totalDr: 0,
        totalCr: 0,
        count: 0,
      });
    }

    let runningSigned = openingSigned;
    let totalCr = 0;
    let totalDr = 0;
    const rows: StockRow[] = [];

    for (const rawTx of rawTransactions) {
      const tx = this.encryption.decryptTransactionText(rawTx);
      const txCurrency = (tx.currency || 'AED').trim().toUpperCase();

      // Update per-currency summary in native currency
      const nativeAmounts = this.computeOwnAccountAmounts(
        tx,
        ownAccount.id,
        true,
      );
      const summaryEntry = currencyMap.get(txCurrency) ?? {
        signed: 0,
        totalDr: 0,
        totalCr: 0,
        count: 0,
      };
      summaryEntry.signed = Number(
        (
          summaryEntry.signed +
          nativeAmounts.drAmount -
          nativeAmounts.crAmount
        ).toFixed(3),
      );
      summaryEntry.totalDr = Number(
        (summaryEntry.totalDr + nativeAmounts.drAmount).toFixed(3),
      );
      summaryEntry.totalCr = Number(
        (summaryEntry.totalCr + nativeAmounts.crAmount).toFixed(3),
      );
      summaryEntry.count += 1;
      currencyMap.set(txCurrency, summaryEntry);

      if (normalizedCurrency && txCurrency !== normalizedCurrency) {
        continue;
      }

      const shortTranId = tx.id.slice(-6).toUpperCase();
      const narration = tx.remarks ? `${tx.token} (${tx.remarks})` : tx.token;
      const viewAmounts = normalizedCurrency
        ? nativeAmounts
        : this.computeOwnAccountAmounts(tx, ownAccount.id, false);

      const counterpartyName = viewAmounts.isDebit
        ? (this.encryption.decrypt(tx.creditAccount?.name) ??
          tx.creditAccount?.name)
        : (this.encryption.decrypt(tx.debitAccount?.name) ??
          tx.debitAccount?.name);

      runningSigned = Number(
        (
          runningSigned +
          viewAmounts.drAmount -
          viewAmounts.crAmount
        ).toFixed(3),
      );
      totalDr = Number((totalDr + viewAmounts.drAmount).toFixed(3));
      totalCr = Number((totalCr + viewAmounts.crAmount).toFixed(3));

      rows.push({
        id: `${tx.id}-${viewAmounts.isDebit ? 'dr' : 'cr'}`,
        tranId: shortTranId,
        date: tx.date.toISOString(),
        particular: counterpartyName || 'Transaction',
        narration,
        currency: txCurrency,
        crAmount: viewAmounts.crAmount,
        drAmount: viewAmounts.drAmount,
        balance: Math.abs(runningSigned),
        balanceType: runningSigned >= 0 ? 'Dr' : 'Cr',
      });
    }

    const currencySummaries: CurrencyStockSummary[] = Array.from(
      currencyMap.entries(),
    )
      .sort(([a], [b]) => {
        if (a === 'AED') return -1;
        if (b === 'AED') return 1;
        return a.localeCompare(b);
      })
      .map(([curr, entry]) => ({
        currency: curr,
        balance: Math.abs(Number(entry.signed.toFixed(3))),
        balanceType: entry.signed >= 0 ? ('Dr' as const) : ('Cr' as const),
        totalDr: entry.totalDr,
        totalCr: entry.totalCr,
        transactionCount: entry.count,
      }));

    return {
      currency: normalizedCurrency ?? 'ALL',
      ownAccount: {
        id: ownAccount.id,
        code: ownAccount.code,
        name: ownAccount.name,
      },
      openingBalance: {
        amount: Math.abs(Number(openingSigned.toFixed(3))),
        type: openingSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
      rows,
      currencySummaries,
      totals: {
        crAmount: Number(totalCr.toFixed(3)),
        drAmount: Number(totalDr.toFixed(3)),
        balance: Math.abs(Number(runningSigned.toFixed(3))),
        balanceType: runningSigned >= 0 ? ('Dr' as const) : ('Cr' as const),
      },
    };
  }
}
