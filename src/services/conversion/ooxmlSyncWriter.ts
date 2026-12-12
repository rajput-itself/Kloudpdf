/**
 * KloudPDF — Synchronous Pure-TypeScript OOXML (.xlsx) Writer
 * Replaces SheetJS XLSX.write on legacy synchronous fallback paths with zero dependencies.
 */

export interface SyncXlsxCell {
  type: 's' | 'n' | 'z';
  value?: string | number;
  numFmt?: string;
}

export interface SyncXlsxSheet {
  name: string;
  rows: (SyncXlsxCell | undefined)[][];
  colWidths?: number[];
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colLetter(colIdx0: number): string {
  let n = colIdx0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(sheet: SyncXlsxSheet, fmtToStyleId: Map<string, number>): string {
  const colsXml =
    sheet.colWidths && sheet.colWidths.length > 0
      ? `<cols>${sheet.colWidths
          .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${Math.max(8, w)}" customWidth="1"/>`)
          .join('')}</cols>`
      : '';

  const rowsXml = sheet.rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const cellsXml = row
        .map((cell, cIdx) => {
          if (!cell || cell.type === 'z' || cell.value === undefined) return '';
          const ref = `${colLetter(cIdx)}${rNum}`;
          const sid = cell.numFmt ? (fmtToStyleId.get(cell.numFmt) ?? 0) : 0;
          const styleAttr = sid > 0 ? ` s="${sid}"` : '';
          if (cell.type === 'n' && typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `<c r="${ref}"${styleAttr}><v>${cell.value}</v></c>`;
          }
          const txt = escapeXml(String(cell.value));
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${txt}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    colsXml +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  );
}

function storeZipEntries(entries: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.bytes;
    const sum = crc32(data);

    const localHdr = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(localHdr.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, 0x0800, true);
    ldv.setUint16(8, 0, true); // stored (method 0)
    ldv.setUint32(14, sum, true);
    ldv.setUint32(18, data.length, true);
    ldv.setUint32(22, data.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    localHdr.set(nameBytes, 30);

    localParts.push(localHdr, data);

    const centralHdr = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(centralHdr.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint32(16, sum, true);
    cdv.setUint32(20, data.length, true);
    cdv.setUint32(24, data.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    centralHdr.set(nameBytes, 46);
    centralParts.push(centralHdr);

    offset += localHdr.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, offset, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let p = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

export function writeSyncXlsxWorkbook(sheets: SyncXlsxSheet[]): Uint8Array {
  const encoder = new TextEncoder();
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }];

  const sheetOverrides = safeSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheetOverrides +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const sheetsListXml = safeSheets
    .map(
      (s, idx) =>
        `<sheet name="${escapeXml(s.name.slice(0, 31) || `Sheet${idx + 1}`)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join('');

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheetsListXml}</sheets>` +
    `</workbook>`;

  const sheetRels = safeSheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('');

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheetRels +
    `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const customFmts: Array<{ fmt: string; numFmtId: number; styleId: number }> = [];
  const fmtToStyleId = new Map<string, number>([
    ['@', 1],
    ['#,##0.00', 2],
    ['0.00', 2],
    ['#,##0', 3],
  ]);
  for (const s of safeSheets) {
    for (const row of s.rows) {
      for (const cell of row) {
        if (cell?.numFmt && !fmtToStyleId.has(cell.numFmt)) {
          const numFmtId = 164 + customFmts.length;
          const styleId = 4 + customFmts.length;
          customFmts.push({ fmt: cell.numFmt, numFmtId, styleId });
          fmtToStyleId.set(cell.numFmt, styleId);
        }
      }
    }
  }

  const numFmtsXml =
    customFmts.length > 0
      ? `<numFmts count="${customFmts.length}">${customFmts
          .map((f) => `<numFmt numFmtId="${f.numFmtId}" formatCode="${escapeXml(f.fmt)}"/>`)
          .join('')}</numFmts>`
      : '';
  const customXfsXml = customFmts
    .map((f) => `<xf numFmtId="${f.numFmtId}" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>`)
    .join('');

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    numFmtsXml +
    `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>` +
    `<borders count="1"><border/></borders>` +
    `<cellXfs count="${4 + customFmts.length}">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    `<xf numFmtId="49" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    customXfsXml +
    `</cellXfs></styleSheet>`;

  const entries: Array<{ name: string; bytes: Uint8Array }> = [
    { name: '[Content_Types].xml', bytes: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', bytes: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', bytes: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', bytes: encoder.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', bytes: encoder.encode(stylesXml) },
  ];

  safeSheets.forEach((s, idx) => {
    entries.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      bytes: encoder.encode(buildWorksheetXml(s, fmtToStyleId)),
    });
  });

  return storeZipEntries(entries);
}
