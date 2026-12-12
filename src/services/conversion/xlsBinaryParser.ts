/**
 * KloudPDF — Bounded Pure-TypeScript OLE2 / BIFF8 (.xls) Binary Parser
 * Replaces vulnerable SheetJS CE (.xls) parsing with strict bounds and prototype-safe containers.
 */

import type { ParsedSheet, ParsedWorkbook } from './excelToPdf';

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const MAX_SHEETS = 128;
const MAX_ROWS = 10000;
const MAX_COLS = 256;

function isOle2Header(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  return OLE2_MAGIC.every((b, idx) => bytes[idx] === b);
}

function readU16(view: DataView, off: number): number {
  return off + 2 <= view.byteLength ? view.getUint16(off, true) : 0;
}

function readU32(view: DataView, off: number): number {
  return off + 4 <= view.byteLength ? view.getUint32(off, true) : 0;
}

function readI32(view: DataView, off: number): number {
  return off + 4 <= view.byteLength ? view.getInt32(off, true) : 0;
}

function readF64(view: DataView, off: number): number {
  return off + 8 <= view.byteLength ? view.getFloat64(off, true) : 0;
}

function decodeBiffString(bytes: Uint8Array, offset: number, charCount: number, isUtf16: boolean): string {
  const decoder = new TextDecoder(isUtf16 ? 'utf-16le' : 'latin1');
  const byteLen = isUtf16 ? charCount * 2 : charCount;
  const end = Math.min(bytes.length, offset + byteLen);
  return decoder.decode(bytes.subarray(offset, end));
}

function readSectorChain(
  bytes: Uint8Array,
  fat: number[],
  startSec: number,
  sectorSize: number,
  maxBytes: number
): Uint8Array {
  const chunks: Uint8Array[] = [];
  let cur = startSec;
  let total = 0;
  const visited = new Set<number>();
  const sectorCount = Math.floor((bytes.length - 512) / sectorSize);

  while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < sectorCount && !visited.has(cur)) {
    visited.add(cur);
    const start = 512 + cur * sectorSize;
    const slice = bytes.subarray(start, Math.min(bytes.length, start + sectorSize));
    chunks.push(slice);
    total += slice.length;
    if (total >= maxBytes) break;
    cur = fat[cur] ?? ENDOFCHAIN;
  }

  const out = new Uint8Array(Math.min(total, maxBytes));
  let pos = 0;
  for (const ch of chunks) {
    const take = Math.min(ch.length, out.length - pos);
    if (take <= 0) break;
    out.set(ch.subarray(0, take), pos);
    pos += take;
  }
  return out;
}

function extractWorkbookStream(bytes: Uint8Array): Uint8Array {
  if (!isOle2Header(bytes)) {
    throw new Error('Invalid legacy .xls (OLE2) file signature.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorShift = readU16(view, 30);
  const sectorSize = 1 << Math.max(9, Math.min(12, sectorShift));
  const dirStartSec = readU32(view, 48);
  const numFatSectors = readU32(view, 44);
  const difatFirstSec = readU32(view, 68);

  // Build FAT sector index list (first 109 in header + DIFAT chain)
  const fatSecIds: number[] = [];
  for (let i = 0; i < 109 && fatSecIds.length < numFatSectors; i++) {
    const id = readU32(view, 76 + i * 4);
    if (id !== FREESECT && id !== ENDOFCHAIN) fatSecIds.push(id);
  }

  let difatSec = difatFirstSec;
  const difatVisited = new Set<number>();
  while (
    difatSec !== ENDOFCHAIN &&
    difatSec !== FREESECT &&
    fatSecIds.length < numFatSectors &&
    !difatVisited.has(difatSec)
  ) {
    difatVisited.add(difatSec);
    const secStart = 512 + difatSec * sectorSize;
    const entries = sectorSize / 4 - 1;
    for (let i = 0; i < entries && fatSecIds.length < numFatSectors; i++) {
      const id = readU32(view, secStart + i * 4);
      if (id !== FREESECT && id !== ENDOFCHAIN) fatSecIds.push(id);
    }
    difatSec = readU32(view, secStart + entries * 4);
  }

  const fat: number[] = [];
  for (const secId of fatSecIds) {
    const off = 512 + secId * sectorSize;
    for (let p = 0; p + 4 <= sectorSize && off + p + 4 <= bytes.length; p += 4) {
      fat.push(readU32(view, off + p));
    }
  }

  const dirBytes = readSectorChain(bytes, fat, dirStartSec, sectorSize, 4 * 1024 * 1024);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);

  // Mini-stream cutoff & root mini-stream if needed
  let miniStreamBytes: Uint8Array | null = null;
  let miniFat: number[] = [];

  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const objType = dirBytes[off + 66];
    const nameLen = Math.min(64, readU16(dirView, off + 64));
    const name =
      nameLen >= 2
        ? new TextDecoder('utf-16le')
            .decode(dirBytes.subarray(off, off + nameLen - 2))
            .replace(/\0/g, '')
        : '';

    if (objType === 5) {
      const miniStreamStart = readU32(dirView, off + 116);
      const miniSize = readU32(dirView, off + 120);
      const miniFatStart = readU32(dirView, 60);
      if (miniStreamStart !== ENDOFCHAIN && miniSize > 0) {
        miniStreamBytes = readSectorChain(bytes, fat, miniStreamStart, sectorSize, miniSize);
      }
      if (miniFatStart !== ENDOFCHAIN) {
        const mfBytes = readSectorChain(bytes, fat, miniFatStart, sectorSize, 1024 * 1024);
        const mfView = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
        miniFat = [];
        for (let p = 0; p + 4 <= mfBytes.length; p += 4) {
          miniFat.push(readU32(mfView, p));
        }
      }
    }

    if (objType === 2 && (name === 'Workbook' || name === 'Book')) {
      const startSec = readU32(dirView, off + 116);
      const streamSize = readU32(dirView, off + 120);
      if (streamSize < 4096 && miniStreamBytes && miniFat.length > 0) {
        const out = new Uint8Array(streamSize);
        let cur = startSec;
        let written = 0;
        const visited = new Set<number>();
        while (cur !== ENDOFCHAIN && cur !== FREESECT && written < streamSize && !visited.has(cur)) {
          visited.add(cur);
          const sOff = cur * 64;
          const chunk = miniStreamBytes.subarray(sOff, sOff + Math.min(64, streamSize - written));
          out.set(chunk, written);
          written += chunk.length;
          cur = miniFat[cur] ?? ENDOFCHAIN;
        }
        return out;
      }
      return readSectorChain(bytes, fat, startSec, sectorSize, streamSize);
    }
  }

  throw new Error('Could not locate Workbook stream inside .xls file.');
}

function decodeRkValue(rk: number): number {
  const isInt = (rk & 0x02) !== 0;
  const div100 = (rk & 0x01) !== 0;
  let num: number;
  if (isInt) {
    num = rk >> 2;
  } else {
    const buf = new ArrayBuffer(8);
    const dv = new DataView(buf);
    dv.setUint32(4, rk & 0xfffffffc, true);
    dv.setUint32(0, 0, true);
    num = dv.getFloat64(0, true);
  }
  return div100 ? num / 100 : num;
}

interface BiffRecord {
  type: number;
  data: Uint8Array;
}

function readRecords(stream: Uint8Array): BiffRecord[] {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const recs: BiffRecord[] = [];
  let pos = 0;
  while (pos + 4 <= stream.length) {
    const type = readU16(view, pos);
    const len = readU16(view, pos + 2);
    pos += 4;
    if (pos + len > stream.length) break;
    recs.push({ type, data: stream.subarray(pos, pos + len) });
    pos += len;
  }
  return recs;
}

function parseSstStrings(recs: BiffRecord[], startIdx: number): string[] {
  const sstRec = recs[startIdx]!;
  const chunks = [sstRec.data];
  for (let i = startIdx + 1; i < recs.length && recs[i]!.type === 0x003c; i++) {
    chunks.push(recs[i]!.data);
  }
  const combined = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.length;
  }

  if (combined.length < 8) return [];
  const dv = new DataView(combined.buffer, combined.byteOffset, combined.byteLength);
  const uniqueCount = Math.min(200000, readU32(dv, 4));
  const strings: string[] = [];
  let p = 8;

  for (let s = 0; s < uniqueCount && p + 3 <= combined.length; s++) {
    const charCount = readU16(dv, p);
    const flags = combined[p + 2] ?? 0;
    p += 3;
    const isUtf16 = (flags & 0x01) !== 0;
    const hasExt = (flags & 0x04) !== 0;
    const hasRich = (flags & 0x08) !== 0;
    const richRuns = hasRich && p + 2 <= combined.length ? readU16(dv, p) : 0;
    if (hasRich) p += 2;
    const extBytes = hasExt && p + 4 <= combined.length ? readU32(dv, p) : 0;
    if (hasExt) p += 4;

    const strByteLen = isUtf16 ? charCount * 2 : charCount;
    strings.push(decodeBiffString(combined, p, charCount, isUtf16));
    p += strByteLen + richRuns * 4 + extBytes;
  }

  return strings;
}

/**
 * Parses a legacy BIFF8 (.xls) binary ArrayBuffer into a ParsedWorkbook safely in strict TS.
 */
export function parseLegacyXlsWorkbook(buffer: ArrayBuffer): ParsedWorkbook {
  const bytes = new Uint8Array(buffer);
  const stream = extractWorkbookStream(bytes);
  const recs = readRecords(stream);

  const sheetMeta: Array<{ name: string; offset: number }> = [];
  let sst: string[] = [];

  for (let i = 0; i < recs.length; i++) {
    const rec = recs[i]!;
    const dv = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
    if (rec.type === 0x002f) {
      throw new Error('Encrypted .xls files are not supported. Decrypt or convert to .xlsx first.');
    }
    if (rec.type === 0x0085 && rec.data.length >= 8 && sheetMeta.length < MAX_SHEETS) {
      const sheetOffset = readU32(dv, 0);
      const len = rec.data[6] ?? 0;
      const flags = rec.data[7] ?? 0;
      const isUtf16 = (flags & 0x01) !== 0;
      const rawName = decodeBiffString(rec.data, 8, len, isUtf16).trim() || `Sheet${sheetMeta.length + 1}`;
      if (rawName !== '__proto__' && rawName !== 'constructor' && rawName !== 'prototype') {
        sheetMeta.push({ name: rawName.slice(0, 64), offset: sheetOffset });
      }
    } else if (rec.type === 0x00fc && sst.length === 0) {
      sst = parseSstStrings(recs, i);
    }
  }

  const sheetNames: string[] = [];
  const sheets: Record<string, ParsedSheet> = Object.create(null) as Record<string, ParsedSheet>;

  for (const meta of sheetMeta) {
    const subStream = stream.subarray(meta.offset);
    const sRecs = readRecords(subStream);
    const grid = new Map<number, string[]>();
    let maxColSeen = 0;
    let maxRowSeen = -1;
    let depth = 0;
    let pendingFormulaCell: { r: number; c: number } | null = null;

    const setCell = (r: number, c: number, val: string) => {
      if (r < 0 || r >= MAX_ROWS || c < 0 || c >= MAX_COLS) return;
      let rowArr = grid.get(r);
      if (!rowArr) {
        rowArr = [];
        grid.set(r, rowArr);
      }
      rowArr[c] = val;
      if (r > maxRowSeen) maxRowSeen = r;
      if (c > maxColSeen) maxColSeen = c;
    };

    for (const rec of sRecs) {
      const dv = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      if (rec.type === 0x0809) {
        depth++;
      } else if (rec.type === 0x000a) {
        depth--;
        if (depth <= 0) break;
      } else if (rec.type === 0x00fd && rec.data.length >= 10) {
        // LABELSST
        const r = readU16(dv, 0);
        const c = readU16(dv, 2);
        const idx = readU32(dv, 6);
        setCell(r, c, sst[idx] ?? '');
        pendingFormulaCell = null;
      } else if (rec.type === 0x0204 && rec.data.length >= 8) {
        // LABEL
        const r = readU16(dv, 0);
        const c = readU16(dv, 2);
        const len = readU16(dv, 6);
        const isUtf16 = (rec.data[8] ?? 0) !== 0;
        const text =
          rec.data.length > 9 + len * (isUtf16 ? 2 : 1) - 1
            ? decodeBiffString(rec.data, 9, len, isUtf16)
            : decodeBiffString(rec.data, 8, len, false);
        setCell(r, c, text);
        pendingFormulaCell = null;
      } else if (rec.type === 0x0203 && rec.data.length >= 14) {
        // NUMBER
        const r = readU16(dv, 0);
        const c = readU16(dv, 2);
        setCell(r, c, String(readF64(dv, 6)));
        pendingFormulaCell = null;
      } else if (rec.type === 0x027e && rec.data.length >= 10) {
        // RK
        const r = readU16(dv, 0);
        const c = readU16(dv, 2);
        setCell(r, c, String(decodeRkValue(readI32(dv, 6))));
        pendingFormulaCell = null;
      } else if (rec.type === 0x00bd && rec.data.length >= 10) {
        // MULRK
        const r = readU16(dv, 0);
        const firstCol = readU16(dv, 2);
        const count = Math.floor((rec.data.length - 6) / 6);
        for (let k = 0; k < count; k++) {
          const rk = readI32(dv, 4 + k * 6 + 2);
          setCell(r, firstCol + k, String(decodeRkValue(rk)));
        }
        pendingFormulaCell = null;
      } else if (rec.type === 0x0205 && rec.data.length >= 8) {
        // BOOLERR
        const r = readU16(dv, 0);
        const c = readU16(dv, 2);
        const val = rec.data[6] ?? 0;
        const isErr = (rec.data[7] ?? 0) !== 0;
        setCell(r, c, isErr ? '#ERR' : val ? 'TRUE' : 'FALSE');
        pendingFormulaCell = null;
      } else if (rec.type === 0x0006 && rec.data.length >= 14) {
        // FORMULA cached result
        const r = readU16(dv, 0);
        const c = readU16(dv, 2);
        const marker = readU16(dv, 12);
        if (marker !== 0xffff) {
          setCell(r, c, String(readF64(dv, 6)));
          pendingFormulaCell = null;
        } else if (rec.data[6] === 0) {
          pendingFormulaCell = { r, c };
        }
      } else if (rec.type === 0x0207 && pendingFormulaCell && rec.data.length >= 3) {
        // STRING record immediately following string FORMULA
        const charLen = readU16(dv, 0);
        const isUtf16 = (rec.data[2] ?? 0) !== 0;
        setCell(pendingFormulaCell.r, pendingFormulaCell.c, decodeBiffString(rec.data, 3, charLen, isUtf16));
        pendingFormulaCell = null;
      }
    }

    const rows: string[][] = [];
    for (let r = 0; r <= maxRowSeen; r++) {
      const src = grid.get(r);
      const normalized = Array.from({ length: maxColSeen + 1 }, (_, c) => src?.[c] ?? '');
      rows.push(normalized);
    }

    sheetNames.push(meta.name);
    sheets[meta.name] = { name: meta.name, rows };
  }

  return { sheetNames, sheets };
}
