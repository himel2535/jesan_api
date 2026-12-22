/** What every money record shows of its account: never the whole number. */
export const accountRefSelect = {
  select: { id: true, channel: true, bankName: true, accountName: true, accountNumber: true },
} as const;

interface AccountRow {
  id: string;
  channel: string;
  bankName: string | null;
  accountName: string;
  accountNumber: string;
}

export function accountRef(row: AccountRow | null) {
  return row
    ? {
        id: row.id,
        channel: row.channel,
        bankName: row.bankName,
        accountName: row.accountName,
        numberLast4: row.accountNumber.slice(-4),
      }
    : null;
}

/** "DBBL ••1234", for impact previews and audit lines. */
export function accountLabel(row: AccountRow | null): string | null {
  if (!row) return null;
  return `${row.bankName ?? row.accountName} ••${row.accountNumber.slice(-4)}`;
}
