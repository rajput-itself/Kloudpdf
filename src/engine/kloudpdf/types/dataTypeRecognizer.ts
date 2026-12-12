import type { CanonicalDataType } from '../types';

export interface ParsedCellValue {
  typedValue: string | number | Date | null;
  dataType: CanonicalDataType;
  numFmt?: string;
}

const IDENTIFIER_HEADER_RE =
  /^(?:roll(?:\s*(?:no\.?|number))?|ref(?:erence)?(?:\s*(?:no\.?|number))?|acct(?:\s*no\.?)?|account(?:\s*(?:no\.?|number))?|hsn(?:\s*code)?|gstin|sku|id|invoice(?:\s*(?:no\.?|id|#))?|pan|ifsc|zip|postal|phone|mobile)$/i;

export function isIdentifierColumnHeader(headerText: string): boolean {
  return IDENTIFIER_HEADER_RE.test(headerText.trim());
}

/**
 * Escapes formula injection prefixes (=, +, -, @, tab, CR) on non-numeric strings.
 */
export function sanitizeFormulaString(raw: string): { value: string; escaped: boolean } {
  const trimmed = raw.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return { value: `'${raw}`, escaped: true };
  }
  return { value: raw, escaped: false };
}

/**
 * Parses ambiguous/formatted cell text into conservative typed spreadsheet values
 * without losing leading zeros, precision on 15+ digit IDs, or financial signs.
 */
export function parseTypedCellValue(
  raw: string,
  columnIsIdentifier: boolean = false
): ParsedCellValue {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { typedValue: null, dataType: 'empty' };
  }

  // Leading-zero identifiers ("00123") and 15+ digit integers ("987654321012345678") must stay text
  if (/^0\d+$/.test(trimmed) || /^\d{15,}$/.test(trimmed)) {
    return { typedValue: trimmed, dataType: 'identifier' };
  }

  if (columnIsIdentifier && /^\d+$/.test(trimmed)) {
    return { typedValue: trimmed, dataType: 'identifier' };
  }

  // Percentage (e.g., "18.5%", "-4.2%", "(3.5%)")
  const acctPct = /^\(-?\d+(?:[.,]\d+)?%\)$/.test(trimmed);
  const pctBody = acctPct ? trimmed.slice(1, -1) : trimmed;
  const pctMatch = pctBody.match(/^([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const num = Number(pctMatch[1]!.replace(/,/g, ''));
    if (Number.isFinite(num)) {
      return {
        typedValue: (acctPct ? -Math.abs(num) : num) / 100,
        dataType: 'percentage',
        numFmt: '0.00%',
      };
    }
  }

  // Currency or numeric (Western/Indian commas, or unambiguous European 1.234,56)
  const accounting = /^\(.*\)$/.test(trimmed);
  const amount = accounting ? trimmed.slice(1, -1).trim() : trimmed;

  const currencyAndNum = amount.match(
    /^([+-]?)\s*([$€£¥₹]?)\s*(\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?)\s*([$€£¥₹]?)$/
  );
  if (currencyAndNum && (currencyAndNum[2] || currencyAndNum[4] || !/^0\d+$/.test(currencyAndNum[3]!))) {
    const rawNum = currencyAndNum[3]!;
    if (/^\d{15,}$/.test(rawNum.replace(/[.,]/g, ''))) {
      return { typedValue: trimmed, dataType: 'identifier' };
    }
    const numeric = Number(rawNum.replace(/,/g, ''));
    if (Number.isFinite(numeric)) {
      const symbol = currencyAndNum[2] || currencyAndNum[4] || '';
      const signed = accounting || currencyAndNum[1] === '-' ? -numeric : numeric;
      const hasDecimal = /\./.test(rawNum);
      const hasComma = /,/.test(rawNum);
      let numFmt: string | undefined;
      if (symbol) {
        numFmt = `"${symbol}"#,##0.00`;
      } else if (hasDecimal || hasComma) {
        numFmt = hasDecimal ? '#,##0.00' : '#,##0';
      }
      return {
        typedValue: signed,
        dataType: symbol ? 'currency' : 'number',
        numFmt,
      };
    }
  }

  // Unambiguous European decimal format (e.g., "1.234,56" or "€ 125,50")
  const euroMatch = amount.match(/^([+-]?)\s*(€?)\s*(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})\s*(€?)$/);
  if (euroMatch && (euroMatch[2] || euroMatch[4] || /\.\d{3},/.test(euroMatch[3]!))) {
    const normalized = euroMatch[3]!.replace(/\./g, '').replace(',', '.');
    const numeric = Number(normalized);
    if (Number.isFinite(numeric)) {
      const symbol = euroMatch[2] || euroMatch[4] || '';
      const signed = accounting || euroMatch[1] === '-' ? -numeric : numeric;
      return {
        typedValue: signed,
        dataType: symbol ? 'currency' : 'number',
        numFmt: symbol ? `"${symbol}"#,##0.00` : '#,##0.00',
      };
    }
  }

  // Conservative ISO 8601 date check (YYYY-MM-DD) — ambiguous DD/MM vs MM/DD kept safely as text
  const isoDate = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) {
    const year = Number(isoDate[1]);
    const month = Number(isoDate[2]);
    const day = Number(isoDate[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const dt = new Date(Date.UTC(year, month - 1, day));
      if (dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
        return { typedValue: dt, dataType: 'date', numFmt: 'yyyy-mm-dd' };
      }
    }
  }

  const guarded = sanitizeFormulaString(raw);
  return {
    typedValue: guarded.value,
    dataType: guarded.escaped ? 'formula-escaped' : 'text',
  };
}
