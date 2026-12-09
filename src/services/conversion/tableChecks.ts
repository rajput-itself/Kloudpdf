// Only check explicitly labelled columns and unambiguous monetary values.
// A discrepancy is advisory; the source value is always retained.
function amount(text: string | undefined): number | undefined {
  if (!text?.trim()) return undefined;
  const raw = text.trim().replace(/^[$₹£€]\s*/, '');
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(raw)) return undefined;
  return Math.round(Number(raw.replace(/,/g, '')) * 100);
}

export function checkTableRows(rows: string[][]): Map<number, string> {
  const warnings = new Map<number, string>();
  const header = (rows[0] ?? []).map(x => x.toLowerCase().trim());
  const debit = header.indexOf('debit'), credit = header.indexOf('credit'), balance = header.indexOf('balance');
  const taxable = header.findIndex(x => /^(taxable|taxable value|taxable amount)$/.test(x));
  const taxes = header.flatMap((x, i) => /^(cgst|sgst|igst)(?:\s|$)/.test(x) ? [i] : []);
  const total = header.findIndex(x => /^(total|net|net amount)$/.test(x));
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    if (r > 1 && debit >= 0 && credit >= 0 && balance >= 0) {
      const prev = amount(rows[r-1]![balance]), now = amount(row[balance]);
      const d = row[debit]?.trim() ? amount(row[debit]) : 0;
      const c = row[credit]?.trim() ? amount(row[credit]) : 0;
      if (prev !== undefined && now !== undefined && d !== undefined && c !== undefined && prev - d + c !== now)
        warnings.set(r, 'Check the running balance and transaction order.');
    }
    if (taxable >= 0 && total >= 0 && taxes.length) {
      const base = amount(row[taxable]), net = amount(row[total]);
      const tax = taxes.map(i => amount(row[i]));
      if (base !== undefined && net !== undefined && tax.every((v): v is number => v !== undefined) &&
          base + tax.reduce((a,b) => a+b, 0) !== net)
        warnings.set(r, 'Check the printed total, taxes, and any additional charges.');
    }
  }
  return warnings;
}
