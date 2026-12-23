/**
 * Returns true if the account is a system brokerage/commission account.
 * Brokerage accounts are excluded from transaction party dropdowns and
 * cannot be designated as a company's Own Account.
 */
export function isBrokerageAccount(account: {
  name?: string | null;
  groupName?: string | null;
}): boolean {
  const nameLower = (account.name ?? '').toLowerCase().replace(/\s+/g, '');
  const groupLower = (account.groupName ?? '').toLowerCase().trim();
  return (
    nameLower === 'brokragea/c' ||
    nameLower === 'brokeragea/c' ||
    groupLower === 'brokerage'
  );
}
