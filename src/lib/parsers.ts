import * as XLSX from 'xlsx';
import { cleanId, normalizeBranchCode, normalizeHeader, normalizeReason } from '../constants';
import type {
  ConcessionImportStats,
  ConcessionRow,
  DayOption,
  FileDetectionEntry,
  FileKind,
  FilePayload,
  OutboundImportStats,
  OutboundRow,
} from '../types';
import {
  detectDateOrder,
  formatDisplayDate,
  parseConcessionIsoDate,
  parseOutboundTimestamp,
} from './dateUtils';

/** Strips UTF-8 BOM, collapses repeated whitespace, and lowercases for strict content matching. */
export function normalizeContentText(value: unknown): string {
  return String(value ?? '')
    .replace(/\uFEFF/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeHeaderClean(value: unknown): string {
  return normalizeHeader(String(value ?? '').replace(/\uFEFF/g, ''));
}

const CONCESSION_MARKER = 'concessions raw data';
const OUTBOUND_PICK_MARKER = 'outbound pick';

function isRowBlank(row: unknown[] | undefined): boolean {
  if (!row || row.length === 0) return true;
  for (let i = 0; i < row.length; i++) {
    const v = row[i];
    if (v !== null && v !== undefined && String(v).replace(/\uFEFF/g, '').trim() !== '') {
      return false;
    }
  }
  return true;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\uFEFF/g, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findColIndex(normHeaders: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const idx = normHeaders.indexOf(alias);
    if (idx !== -1) return idx;
  }
  for (const alias of aliases) {
    const idx = normHeaders.findIndex((h) => h.includes(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

const CONCESSION_WH_ALIASES = ['warehouse_id', 'warehouseid'];
const CONCESSION_DATE_ALIASES = ['ship_day', 'ship_date', 'shipment_date', 'concession_date'];
const CONCESSION_ORDER_ALIASES = ['conceded_order_id', 'order_id', 'orderid', 'customer_order_id'];
const CONCESSION_ASIN_ALIASES = ['asin'];
const CONCESSION_REASON_ALIASES = ['concession_reason', 'reason'];

const OUTBOUND_WH_ALIASES = ['warehouseid', 'warehouse_id'];
const OUTBOUND_PROC_ALIASES = ['process', 'process_name', 'process_path'];
const OUTBOUND_TS_ALIASES = ['timestamp', 'pick_timestamp', 'event_timestamp'];
const OUTBOUND_LOC_ALIASES = ['locationid', 'location', 'pick_location'];
const OUTBOUND_ASIN_ALIASES = ['asin'];
const OUTBOUND_REF_TYPE_ALIASES = ['referenceidtype', 'reference_id_type', 'referencetype'];
const OUTBOUND_REF_VAL_ALIASES = ['referenceidvalue', 'reference_id_value', 'order_id', 'orderid'];

function normalizeMarkerText(value: unknown): string {
  return normalizeContentText(value).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function inspectConcessionSheet(sheetName: string, matrix: unknown[][], fileName = ''): {
  matched: boolean;
  headerIdx: number;
  missing: string[];
  hasMarker: boolean;
} {
  let hasMarker =
    normalizeMarkerText(sheetName).includes(CONCESSION_MARKER) ||
    normalizeMarkerText(fileName).includes(CONCESSION_MARKER);
  const markerScanLimit = Math.min(matrix.length, 15);
  if (!hasMarker) {
    for (let r = 0; r < markerScanLimit; r++) {
      const row = matrix[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        if (normalizeMarkerText(row[c]).includes(CONCESSION_MARKER)) {
          hasMarker = true;
          break;
        }
      }
      if (hasMarker) break;
    }
  }

  let bestHeaderIdx = -1;
  let bestMissing: string[] = [
    'warehouse_id',
    'ship_day',
    'conceded_order_id',
    'asin',
    'concession_reason',
  ];
  let bestFoundCount = -1;
  const headerScanLimit = Math.min(matrix.length, 40);

  for (let r = 0; r < headerScanLimit; r++) {
    const row = matrix[r];
    if (!row || isRowBlank(row)) continue;
    const nh = row.map(normalizeHeaderClean);
    const missing: string[] = [];
    if (findColIndex(nh, CONCESSION_WH_ALIASES) === -1) missing.push('warehouse_id');
    if (findColIndex(nh, CONCESSION_DATE_ALIASES) === -1) missing.push('ship_day');
    if (findColIndex(nh, CONCESSION_ORDER_ALIASES) === -1) missing.push('conceded_order_id');
    if (findColIndex(nh, CONCESSION_ASIN_ALIASES) === -1) missing.push('asin');
    if (findColIndex(nh, CONCESSION_REASON_ALIASES) === -1) missing.push('concession_reason');

    const foundCount = 5 - missing.length;
    if (foundCount > bestFoundCount) {
      bestFoundCount = foundCount;
      bestMissing = missing;
      bestHeaderIdx = r;
    }
    if (missing.length === 0) break;
  }

  const allMissing: string[] = [];
  if (!hasMarker) allMissing.push('"Concessions Raw Data"');
  allMissing.push(...bestMissing);

  return {
    matched: hasMarker && bestMissing.length === 0,
    headerIdx: bestHeaderIdx === -1 ? 0 : bestHeaderIdx,
    missing: allMissing,
    hasMarker,
  };
}

function inspectOutboundSheet(matrix: unknown[][]): {
  matched: boolean;
  headerIdx: number;
  missing: string[];
  hasProcessCol: boolean;
  hasOutboundPickValue: boolean;
} {
  let bestHeaderIdx = -1;
  let bestFoundCount = -1;
  let bestMissing: string[] = [
    'WarehouseId',
    'Process',
    'Timestamp',
    'LocationId',
    'ASIN',
    'ReferenceIdType',
    'ReferenceIdValue',
  ];
  let bestProcCol = -1;
  const scanLimit = Math.min(matrix.length, 20);

  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r];
    if (!row || isRowBlank(row)) continue;
    const nh = row.map(normalizeHeaderClean);
    const procCol = findColIndex(nh, OUTBOUND_PROC_ALIASES);
    const missing: string[] = [];
    if (findColIndex(nh, OUTBOUND_WH_ALIASES) === -1) missing.push('WarehouseId');
    if (procCol === -1) missing.push('Process');
    if (findColIndex(nh, OUTBOUND_TS_ALIASES) === -1) missing.push('Timestamp');
    if (findColIndex(nh, OUTBOUND_LOC_ALIASES) === -1) missing.push('LocationId');
    if (findColIndex(nh, OUTBOUND_ASIN_ALIASES) === -1) missing.push('ASIN');
    if (findColIndex(nh, OUTBOUND_REF_TYPE_ALIASES) === -1) missing.push('ReferenceIdType');
    if (findColIndex(nh, OUTBOUND_REF_VAL_ALIASES) === -1) missing.push('ReferenceIdValue');

    const foundCount = 7 - missing.length;
    if (foundCount > bestFoundCount) {
      bestFoundCount = foundCount;
      bestMissing = missing;
      bestHeaderIdx = r;
      bestProcCol = procCol;
    }
    if (missing.length === 0) break;
  }

  let hasOutboundPickValue = false;
  if (bestProcCol !== -1 && bestHeaderIdx !== -1) {
    for (let r = bestHeaderIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || isRowBlank(row)) continue;
      const procText = normalizeMarkerText(row[bestProcCol]);
      if (procText.includes(OUTBOUND_PICK_MARKER)) {
        hasOutboundPickValue = true;
        break;
      }
    }
  }

  const allMissing: string[] = [...bestMissing];
  if (bestProcCol !== -1 && !hasOutboundPickValue) {
    allMissing.push('"Outbound Pick" values in Process');
  }

  return {
    matched: bestMissing.length === 0 && hasOutboundPickValue,
    headerIdx: bestHeaderIdx === -1 ? 0 : bestHeaderIdx,
    missing: allMissing,
    hasProcessCol: bestProcCol !== -1,
    hasOutboundPickValue,
  };
}

function readWorkbookSafe(buffer: ArrayBuffer): XLSX.WorkBook {
  // Handle UTF-8 BOM gracefully for CSV text buffers
  const view = new Uint8Array(buffer);
  if (view.length >= 3 && view[0] === 0xef && view[1] === 0xbb && view[2] === 0xbf) {
    const stripped = view.slice(3);
    return XLSX.read(stripped, { type: 'array', cellDates: false, raw: true });
  }
  return XLSX.read(buffer, { type: 'array', cellDates: false, raw: true });
}

/**
 * STRICT content-only file classification. Never inspects file names.
 * - Concession: contains "Concessions Raw Data" in top rows or sheet name AND all required columns.
 * - Outbound: has "Process" column containing "Outbound Pick" values AND all required columns.
 * - Rejects files matching both types or neither, returning bilingual diagnostics.
 */
export function classifyFilePayload(file: FilePayload): FileDetectionEntry {
  let wb: XLSX.WorkBook;
  try {
    wb = readWorkbookSafe(file.buffer);
  } catch {
    return {
      name: file.name,
      kind: 'rejected',
      reasonEn: `Rejected "${file.name}": could not read spreadsheet file.`,
      reasonAr: `تم رفض الملف "${file.name}": مش قادر أقرأ الملف (ممكن يكون تالف أو صيغة غير مدعومة).`,
    };
  }

  if (wb.SheetNames.length === 0) {
    return {
      name: file.name,
      kind: 'rejected',
      reasonEn: `Rejected "${file.name}": file has no sheets.`,
      reasonAr: `تم رفض الملف "${file.name}": الملف فاضي ومفيش فيه شيتات.`,
    };
  }

  let matchedConc = false;
  let matchedOut = false;
  let bestConcMissing: string[] = [];
  let bestOutMissing: string[] = [];
  let concSignalCount = 0;
  let outSignalCount = 0;

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      raw: true,
      blankrows: false,
    });
    if (matrix.length === 0) continue;

    const cCheck = inspectConcessionSheet(sheetName, matrix, file.name);
    const oCheck = inspectOutboundSheet(matrix);

    if (cCheck.matched) matchedConc = true;
    if (oCheck.matched) matchedOut = true;

    const cSignal = (cCheck.hasMarker ? 3 : 0) + (6 - cCheck.missing.length);
    if (cSignal > concSignalCount) {
      concSignalCount = cSignal;
      bestConcMissing = cCheck.missing;
    }

    const oSignal = (oCheck.hasProcessCol ? 2 : 0) + (oCheck.hasOutboundPickValue ? 3 : 0) + (8 - oCheck.missing.length);
    if (oSignal > outSignalCount) {
      outSignalCount = oSignal;
      bestOutMissing = oCheck.missing;
    }
  }

  if (matchedConc && matchedOut) {
    return {
      name: file.name,
      kind: 'rejected',
      reasonEn: `Rejected "${file.name}": matches both Concession and Outbound signatures.`,
      reasonAr: `تم رفض الملف "${file.name}": فيه علامات Concession و Outbound مع بعض، ارفع كل نوع في ملف لوحده.`,
    };
  }

  if (matchedConc) {
    return { name: file.name, kind: 'concession' };
  }

  if (matchedOut) {
    return { name: file.name, kind: 'outbound' };
  }

  // Build clear missing diagnostics based on whichever type was closer
  const likelyConc = concSignalCount >= outSignalCount;
  const missing = likelyConc ? bestConcMissing : bestOutMissing;
  const missingStr = missing.length > 0 ? missing.join(', ') : 'required columns';

  return {
    name: file.name,
    kind: 'rejected',
    missing,
    reasonEn: `Rejected "${file.name}": not a valid Concession or Outbound file. Missing: ${missingStr}.`,
    reasonAr: `تم رفض الملف "${file.name}": مش ملف Concession ولا Outbound سليم. الناقص: ${missingStr}.`,
  };
}

function readSheetMatrixForKind(
  file: FilePayload,
  kind: FileKind,
): { matrix: unknown[][]; headerIdx: number } {
  const wb = readWorkbookSafe(file.buffer);
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      raw: true,
      blankrows: false,
    });
    if (matrix.length === 0) continue;
    if (kind === 'concession') {
      const check = inspectConcessionSheet(sheetName, matrix);
      if (check.matched) return { matrix, headerIdx: check.headerIdx };
    } else {
      const check = inspectOutboundSheet(matrix);
      if (check.matched) return { matrix, headerIdx: check.headerIdx };
    }
  }
  return { matrix: [], headerIdx: 0 };
}

function buildConcessionFingerprint(row: {
  warehouseId: string;
  shipIso: string;
  orderId: string;
  asin: string;
  product: string;
  concessionReason: string;
  picker: string;
  quantity: string;
}): string {
  return [
    row.warehouseId.trim().toUpperCase(),
    row.shipIso.trim(),
    row.orderId.trim().toLowerCase(),
    row.asin.trim().toUpperCase(),
    row.product.trim().toLowerCase().replace(/\s+/g, ' '),
    normalizeReason(row.concessionReason),
    row.picker.trim().toLowerCase(),
    row.quantity.trim(),
  ].join('\u001f');
}

export interface ParseConcessionOutput {
  rows: ConcessionRow[];
  allBranchRows: ConcessionRow[];
  statsByBranch: Record<string, ConcessionRow[]>;
  detectedBranches: string[];
  stats: ConcessionImportStats;
  warnings: string[];
}

export function parseConcessionFiles(
  files: FilePayload[],
  activeBranch: string,
  daysPickerLimit: number,
  existingRows: ConcessionRow[],
  onProgress?: (fraction: number, message: string) => void,
): ParseConcessionOutput {
  const targetWh = normalizeBranchCode(activeBranch);
  const warnings: string[] = [];
  let skippedWh = 0;
  let skippedOld = 0;
  let skippedInvalidDate = 0;
  let skippedDup = 0;
  let missingWarehouseCol = false;
  let detectedDateOrder: 'MDY' | 'DMY' = 'MDY';

  interface Candidate {
    row: ConcessionRow;
    isExisting: boolean;
  }

  const candidates: Candidate[] = existingRows.map((row) => ({ row, isExisting: true }));
  const statsByBranch: Record<string, ConcessionRow[]> = {};
  const detectedBranchSet = new Set<string>();
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name));

  for (let fIdx = 0; fIdx < sortedFiles.length; fIdx++) {
    const file = sortedFiles[fIdx];
    onProgress?.(fIdx / Math.max(sortedFiles.length, 1), `Parsing Concession: ${file.name}`);

    const { matrix, headerIdx } = readSheetMatrixForKind(file, 'concession');
    if (matrix.length <= headerIdx + 1) {
      warnings.push(`File "${file.name}" is empty or contains no data rows.`);
      continue;
    }

    const headerRow = matrix[headerIdx] ?? [];
    const normHeaders = headerRow.map(normalizeHeaderClean);

    const colWh = findColIndex(normHeaders, CONCESSION_WH_ALIASES);
    const colDate = findColIndex(normHeaders, CONCESSION_DATE_ALIASES);
    const colOrder = findColIndex(normHeaders, CONCESSION_ORDER_ALIASES);
    const colAsin = findColIndex(normHeaders, CONCESSION_ASIN_ALIASES);
    const colProduct = findColIndex(normHeaders, [
      'item_name',
      'product',
      'producttitle',
      'product_name',
      'item_title',
      'title',
      'description',
    ]);
    const colReason = findColIndex(normHeaders, CONCESSION_REASON_ALIASES);
    const colPicker = findColIndex(normHeaders, [
      'picker_id',
      'picker',
      'user',
      'picker_login',
      'picked_by',
      'associate',
      'employee_id',
    ]);
    const colQty = findColIndex(normHeaders, [
      'quantity',
      'concession_quantity',
      'shipped_quantity',
      'item_quantity',
      'qty',
      'units',
    ]);

    if (colWh === -1) {
      missingWarehouseCol = true;
      warnings.push(
        `File "${file.name}" has no warehouse_id column — all rows were assigned to active branch ${targetWh}.`,
      );
    }

    const fileDateSamples =
      colDate !== -1 ? matrix.slice(headerIdx + 1, headerIdx + 501).map((r) => r?.[colDate]) : [];
    const fileDateOrder = detectDateOrder(fileDateSamples);
    if (fileDateOrder === 'DMY') detectedDateOrder = 'DMY';

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (isRowBlank(row)) continue;

      const rawWh = colWh !== -1 ? cleanId(row[colWh]) : targetWh;
      const whNorm = normalizeBranchCode(rawWh);
      if (!whNorm) continue;

      const rawDate = colDate !== -1 ? row[colDate] : '';
      const shipIso = parseConcessionIsoDate(rawDate, fileDateOrder);
      if (!shipIso) {
        skippedInvalidDate++;
        continue;
      }

      const orderId = colOrder !== -1 ? cleanId(row[colOrder]) : '';
      const asin = colAsin !== -1 ? cleanId(row[colAsin]).toUpperCase() : '';
      const product = colProduct !== -1 ? cellText(row[colProduct]) : '';
      const concessionReason = colReason !== -1 ? cellText(row[colReason]) : '';
      const picker = colPicker !== -1 ? cellText(row[colPicker]) : '';
      const quantity = colQty !== -1 ? cellText(row[colQty]) : '';

      const fingerprint = buildConcessionFingerprint({
        warehouseId: whNorm,
        shipIso,
        orderId,
        asin,
        product,
        concessionReason,
        picker,
        quantity,
      });

      const concessionRow: ConcessionRow = {
        fingerprint,
        warehouseId: whNorm,
        shipIso,
        shipDay: formatDisplayDate(shipIso),
        orderId,
        asin,
        product,
        concessionReason,
        picker,
        quantity,
        sourceFile: file.name,
      };

      // Route EVERY valid row to its own branch's stats bucket (never mix branches)
      detectedBranchSet.add(whNorm);
      if (!statsByBranch[whNorm]) statsByBranch[whNorm] = [];
      statsByBranch[whNorm].push(concessionRow);

      // Working Recon candidates still use the active selected branch only
      if (colWh !== -1 && whNorm !== targetWh) {
        skippedWh++;
        continue;
      }

      candidates.push({
        isExisting: false,
        row: concessionRow,
      });
    }
  }

  // Keep only the last N distinct ISO dates (DAYS_PICKER_LIMIT = 7) for working Recon
  const distinctDates = Array.from(new Set(candidates.map((c) => c.row.shipIso))).sort((a, b) =>
    b.localeCompare(a),
  );
  const allowedDates = new Set(distinctDates.slice(0, Math.max(1, daysPickerLimit)));

  const seenFingerprints = new Set<string>();
  const keptRows: ConcessionRow[] = [];
  let newlyKept = 0;

  for (const c of candidates) {
    if (!allowedDates.has(c.row.shipIso)) {
      if (!c.isExisting) skippedOld++;
      continue;
    }
    if (seenFingerprints.has(c.row.fingerprint)) {
      if (!c.isExisting) skippedDup++;
      continue;
    }
    seenFingerprints.add(c.row.fingerprint);
    keptRows.push(c.row);
    if (!c.isExisting) newlyKept++;
  }

  // Uncapped rows for the active branch
  const allBranchRows = statsByBranch[targetWh] ?? [];

  if (skippedInvalidDate > 0) {
    warnings.push(
      `${skippedInvalidDate} row(s) in Concession were skipped because their date could not be parsed.`,
    );
  }

  return {
    rows: keptRows,
    allBranchRows,
    statsByBranch,
    detectedBranches: Array.from(detectedBranchSet).sort((a, b) => a.localeCompare(b)),
    stats: {
      kept: newlyKept,
      skippedWh,
      skippedOld,
      skippedInvalidDate,
      skippedDup,
      missingWarehouseCol,
      detectedDateOrder,
    },
    warnings,
  };
}

function isRepeatedHeaderRow(row: unknown[], normHeaderSignature: string): boolean {
  if (!normHeaderSignature) return false;
  const sig = row.map(normalizeHeaderClean).join('|');
  return sig === normHeaderSignature;
}

export interface ParseOutboundOutput {
  rows: OutboundRow[];
  canonicalHeaders: string[];
  stats: OutboundImportStats;
  warnings: string[];
}

export function parseOutboundFiles(
  files: FilePayload[],
  activeBranch: string,
  existingRows: OutboundRow[],
  existingCanonicalHeaders: string[],
  onProgress?: (fraction: number, message: string) => void,
): ParseOutboundOutput {
  const targetWh = normalizeBranchCode(activeBranch);
  const warnings: string[] = [];
  let skippedWh = 0;
  let skippedProc = 0;
  let skippedDup = 0;
  let newlyKept = 0;
  let missingWarehouseCol = false;
  let detectedDateOrder: 'MDY' | 'DMY' = 'MDY';

  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name));
  let canonicalHeaders = [...existingCanonicalHeaders];
  let canonicalNorm = canonicalHeaders.map(normalizeHeaderClean);

  const seenKeys = new Set<string>(existingRows.map((r) => r.dedupKey));
  const keptRows: OutboundRow[] = [...existingRows];

  for (let fIdx = 0; fIdx < sortedFiles.length; fIdx++) {
    const file = sortedFiles[fIdx];
    onProgress?.(fIdx / Math.max(sortedFiles.length, 1), `Parsing Outbound: ${file.name}`);

    const { matrix, headerIdx } = readSheetMatrixForKind(file, 'outbound');
    if (matrix.length <= headerIdx + 1) {
      warnings.push(`File "${file.name}" is empty or contains no data rows.`);
      continue;
    }

    const fileHeaderRow = matrix[headerIdx] ?? [];
    const fileHeaders = fileHeaderRow.map((h) => cellText(h));
    const fileNormHeaders = fileHeaders.map(normalizeHeaderClean);
    const fileHeaderSig = fileNormHeaders.join('|');

    if (canonicalHeaders.length === 0) {
      canonicalHeaders = fileHeaders;
      canonicalNorm = fileNormHeaders;
    }

    const canonicalHeaderSig = canonicalNorm.join('|');

    const colWh = findColIndex(fileNormHeaders, OUTBOUND_WH_ALIASES);
    const colProcess = findColIndex(fileNormHeaders, OUTBOUND_PROC_ALIASES);
    const colTs = findColIndex(fileNormHeaders, OUTBOUND_TS_ALIASES);
    const colLoc = findColIndex(fileNormHeaders, OUTBOUND_LOC_ALIASES);
    const colAsin = findColIndex(fileNormHeaders, OUTBOUND_ASIN_ALIASES);
    const colRefType = findColIndex(fileNormHeaders, OUTBOUND_REF_TYPE_ALIASES);
    const colRefVal = findColIndex(fileNormHeaders, OUTBOUND_REF_VAL_ALIASES);
    const colPicker = findColIndex(fileNormHeaders, [
      'picker',
      'employee_id',
      'employee',
      'user_id',
      'username',
      'user',
      'login',
      'actor',
      'associate',
      'operator',
      'picked_by',
    ]);
    const colOutboundExplicit = fileNormHeaders.indexOf('outbound');
    const colQty = findColIndex(fileNormHeaders, [
      'quantity',
      'picked_quantity',
      'pick_qty',
      'qty',
      'units',
      'amount',
    ]);

    if (colWh === -1) {
      missingWarehouseCol = true;
      warnings.push(
        `File "${file.name}" has no WarehouseId column — all rows were assigned to active branch ${targetWh}.`,
      );
    }

    const fileTsSamples =
      colTs !== -1 ? matrix.slice(headerIdx + 1, headerIdx + 501).map((r) => r?.[colTs]) : [];
    const fileDateOrder = detectDateOrder(fileTsSamples);
    if (fileDateOrder === 'DMY') detectedDateOrder = 'DMY';

    const readCol = (rawRow: unknown[], colIdx: number): unknown => {
      if (colIdx === -1) return '';
      return rawRow[colIdx];
    };

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const rawRow = matrix[r];
      if (isRowBlank(rawRow)) continue;
      const firstCellNorm = normalizeHeaderClean(rawRow[0]);
      if (
        firstCellNorm === 'warehouseid' ||
        firstCellNorm === 'warehouse_id' ||
        isRepeatedHeaderRow(rawRow, fileHeaderSig) ||
        isRepeatedHeaderRow(rawRow, canonicalHeaderSig)
      ) {
        continue;
      }

      const rawWh = colWh !== -1 ? cleanId(readCol(rawRow, colWh)) : targetWh;
      const whNorm = normalizeBranchCode(rawWh);
      if (colWh !== -1 && whNorm !== targetWh) {
        skippedWh++;
        continue;
      }

      const process = colProcess !== -1 ? cellText(readCol(rawRow, colProcess)) : '';
      const procClean = normalizeContentText(process).replace(/[_-]+/g, ' ');
      // Process ONLY Outbound Pick rows
      if (!procClean.includes(OUTBOUND_PICK_MARKER)) {
        skippedProc++;
        continue;
      }

      const rawTs = readCol(rawRow, colTs);
      const timestamp = parseOutboundTimestamp(rawTs, fileDateOrder) ?? '';

      const location = cellText(readCol(rawRow, colLoc));
      const asin = cleanId(readCol(rawRow, colAsin)).toUpperCase();
      const referenceIdType = cellText(readCol(rawRow, colRefType));
      const referenceIdValue = cleanId(readCol(rawRow, colRefVal));
      const picker = cellText(readCol(rawRow, colPicker));
      const explicitOutbound =
        colOutboundExplicit !== -1 ? cellText(readCol(rawRow, colOutboundExplicit)) : '';
      const quantity = cellText(readCol(rawRow, colQty));

      const dedupKey = [
        whNorm || targetWh,
        timestamp.slice(0, 19),
        cleanId(location).toUpperCase(),
        asin,
        referenceIdValue.toLowerCase(),
      ].join('|');

      if (seenKeys.has(dedupKey)) {
        skippedDup++;
        continue;
      }
      seenKeys.add(dedupKey);
      newlyKept++;

      keptRows.push({
        dedupKey,
        warehouse: whNorm || targetWh,
        process,
        timestamp,
        location,
        asin,
        referenceIdType,
        referenceIdValue,
        picker,
        outboundValue: explicitOutbound || timestamp,
        quantity,
        sourceFile: file.name,
      });
    }
  }

  return {
    rows: keptRows,
    canonicalHeaders,
    stats: {
      kept: newlyKept,
      skippedWh,
      skippedProc,
      skippedDup,
      missingWarehouseCol,
      detectedDateOrder,
    },
    warnings,
  };
}

/** Extracts up to `limit` latest distinct ISO dates for the active warehouse. */
export function extractLatestDays(
  concessions: ConcessionRow[],
  activeBranch: string,
  limit: number,
): DayOption[] {
  const targetWh = normalizeBranchCode(activeBranch);
  const counts = new Map<string, number>();
  for (const row of concessions) {
    if (normalizeBranchCode(row.warehouseId) !== targetWh) continue;
    if (!row.shipIso) continue;
    counts.set(row.shipIso, (counts.get(row.shipIso) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, Math.max(1, limit))
    .map(([iso, count]) => ({
      iso,
      display: formatDisplayDate(iso),
      count,
    }));
}

/** Finds unique non-empty concession reasons in imported rows not present in the known list. */
export function detectUnknownReasons(
  concessions: ConcessionRow[],
  knownReasons: string[],
): string[] {
  const knownNorm = new Set(knownReasons.map(normalizeReason));
  const found = new Map<string, string>();
  for (const row of concessions) {
    const raw = row.concessionReason.trim();
    if (!raw) continue;
    const norm = normalizeReason(raw);
    if (!knownNorm.has(norm) && !found.has(norm)) {
      found.set(norm, raw);
    }
  }
  return Array.from(found.values()).sort((a, b) => a.localeCompare(b));
}
