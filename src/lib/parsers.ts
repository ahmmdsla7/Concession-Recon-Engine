import * as XLSX from 'xlsx';
import { cleanId, normalizeBranchCode, normalizeHeader, normalizeReason } from '../constants';
import type {
  ConcessionImportStats,
  ConcessionRow,
  DayOption,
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

export function classifyFileName(name: string): FileKind {
  return name.toLowerCase().includes('concession') ? 'concession' : 'outbound';
}

function scoreHeadersForKind(matrix: unknown[][]): { conc: number; out: number } {
  let conc = 0;
  let out = 0;
  const limit = Math.min(matrix.length, 40);
  for (let r = 0; r < limit; r++) {
    const row = matrix[r];
    if (!row) continue;
    let rowConc = 0;
    let rowOut = 0;
    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeader(row[c]);
      if (!h) continue;
      if (
        h === 'concession_reason' ||
        h === 'conceded_order_id' ||
        h === 'ship_day' ||
        h === 'concession_date' ||
        h === 'defect_reason' ||
        h === 'return_reason'
      ) {
        rowConc += 3;
      } else if (h === 'item_name' || h === 'picker_id') {
        rowConc += 1;
      }
      if (
        h === 'referenceidvalue' ||
        h === 'reference_id_value' ||
        h === 'referenceidtype' ||
        h === 'reference_id_type' ||
        h === 'locationid' ||
        h === 'process' ||
        h === 'process_name' ||
        h === 'pick_location'
      ) {
        rowOut += 3;
      } else if (h === 'timestamp' || h === 'event_timestamp') {
        rowOut += 1;
      }
    }
    if (rowConc > conc) conc = rowConc;
    if (rowOut > out) out = rowOut;
  }
  return { conc, out };
}

/** Reads workbook once and classifies by actual column headers, falling back to filename. */
export function classifyFilePayload(file: FilePayload): {
  kind: FileKind;
  method: 'headers' | 'filename';
} {
  try {
    const wb = XLSX.read(file.buffer, {
      type: 'array',
      cellDates: false,
      raw: true,
      sheetRows: 45,
    });
    let bestConc = 0;
    let bestOut = 0;
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      if (!ws) continue;
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        raw: true,
        blankrows: false,
      });
      const score = scoreHeadersForKind(matrix);
      if (score.conc > bestConc) bestConc = score.conc;
      if (score.out > bestOut) bestOut = score.out;
    }
    if (bestConc >= 3 && bestConc > bestOut) return { kind: 'concession', method: 'headers' };
    if (bestOut >= 3 && bestOut > bestConc) return { kind: 'outbound', method: 'headers' };
  } catch {
    // Fallback to filename classification below
  }
  return { kind: classifyFileName(file.name), method: 'filename' };
}

function readSheetMatrix(file: FilePayload, preferredKind?: FileKind): unknown[][] {
  const wb = XLSX.read(file.buffer, {
    type: 'array',
    cellDates: false,
    raw: true,
    dense: false,
  });
  if (wb.SheetNames.length === 0) return [];
  if (wb.SheetNames.length === 1) {
    const ws = wb.Sheets[wb.SheetNames[0]];
    return ws
      ? XLSX.utils.sheet_to_json<unknown[]>(ws, {
          header: 1,
          defval: '',
          raw: true,
          blankrows: false,
        })
      : [];
  }

  let bestMatrix: unknown[][] = [];
  let bestScore = -1;
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      raw: true,
      blankrows: false,
    });
    if (matrix.length <= 1) continue;
    const hdrScore = scoreHeadersForKind(matrix);
    const kindMatch =
      preferredKind === 'concession'
        ? hdrScore.conc * 100
        : preferredKind === 'outbound'
          ? hdrScore.out * 100
          : Math.max(hdrScore.conc, hdrScore.out) * 100;
    const totalScore = kindMatch + Math.min(matrix.length, 99);
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestMatrix = matrix;
    }
  }
  return bestMatrix;
}

function isRowBlank(row: unknown[] | undefined): boolean {
  if (!row || row.length === 0) return true;
  for (let i = 0; i < row.length; i++) {
    const v = row[i];
    if (v !== null && v !== undefined && String(v).trim() !== '') return false;
  }
  return true;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r?\n/g, ' ').replace(/\t/g, ' ').trim();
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

function locateConcessionHeaderRow(matrix: unknown[][]): number {
  const scanLimit = Math.min(matrix.length, 40);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c++) {
      const nh = normalizeHeader(row[c]);
      if (nh === 'warehouse_id' || nh === 'warehouseid') {
        return r;
      }
    }
  }
  return 0;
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
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name));

  for (let fIdx = 0; fIdx < sortedFiles.length; fIdx++) {
    const file = sortedFiles[fIdx];
    onProgress?.(fIdx / Math.max(sortedFiles.length, 1), `Parsing Concession: ${file.name}`);

    const matrix = readSheetMatrix(file, 'concession');
    if (matrix.length <= 1) {
      warnings.push(`File "${file.name}" is empty or contains no data rows.`);
      continue;
    }

    const headerIdx = locateConcessionHeaderRow(matrix);
    const headerRow = matrix[headerIdx] ?? [];
    const normHeaders = headerRow.map(normalizeHeader);

    const colWh = findColIndex(normHeaders, [
      'warehouse_id',
      'warehouseid',
      'warehouse',
      'fulfillment_center_id',
      'fc',
      'wh',
      'site',
      'branch',
    ]);
    const colDate = findColIndex(normHeaders, [
      'ship_day',
      'date',
      'ship_date',
      'concession_date',
      'order_date',
      'day',
    ]);
    const colOrder = findColIndex(normHeaders, [
      'conceded_order_id',
      'order_id',
      'referenceidvalue',
      'referenceid',
      'customer_order_id',
      'amazon_order_id',
      'orderid',
      'order_number',
      'order',
    ]);
    const colAsin = findColIndex(normHeaders, ['asin', 'item_asin', 'fnsku', 'sku']);
    const colProduct = findColIndex(normHeaders, [
      'item_name',
      'product',
      'producttitle',
      'product_name',
      'item_title',
      'title',
      'description',
    ]);
    const colReason = findColIndex(normHeaders, [
      'concession_reason',
      'reason',
      'reason_code',
      'defect_reason',
      'return_reason',
      'concession_reason_desc',
    ]);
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

    if (colOrder === -1 || colDate === -1) {
      warnings.push(
        `File "${file.name}" may be missing required columns (Order ID or ship_day). Used header row #${headerIdx + 1}.`,
      );
    }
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
      if (colWh !== -1 && whNorm !== targetWh) {
        skippedWh++;
        continue;
      }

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
        warehouseId: whNorm || targetWh,
        shipIso,
        orderId,
        asin,
        product,
        concessionReason,
        picker,
        quantity,
      });

      candidates.push({
        isExisting: false,
        row: {
          fingerprint,
          warehouseId: whNorm || targetWh,
          shipIso,
          shipDay: formatDisplayDate(shipIso),
          orderId,
          asin,
          product,
          concessionReason,
          picker,
          quantity,
          sourceFile: file.name,
        },
      });
    }
  }

  // Keep only the last N distinct ISO dates (DAYS_PICKER_LIMIT = 7)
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

  // All valid newly imported rows for this branch (uncapped, used for lifetime/monthly Stats ledger)
  const allBranchRows = candidates.filter((c) => !c.isExisting).map((c) => c.row);

  if (skippedInvalidDate > 0) {
    warnings.push(
      `${skippedInvalidDate} row(s) in Concession were skipped because their date could not be parsed.`,
    );
  }

  return {
    rows: keptRows,
    allBranchRows,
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
  const sig = row.map(normalizeHeader).join('|');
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
  let canonicalNorm = canonicalHeaders.map(normalizeHeader);

  const seenKeys = new Set<string>(existingRows.map((r) => r.dedupKey));
  const keptRows: OutboundRow[] = [...existingRows];

  for (let fIdx = 0; fIdx < sortedFiles.length; fIdx++) {
    const file = sortedFiles[fIdx];
    onProgress?.(fIdx / Math.max(sortedFiles.length, 1), `Parsing Outbound: ${file.name}`);

    const matrix = readSheetMatrix(file, 'outbound');
    if (matrix.length <= 1) {
      warnings.push(`File "${file.name}" is empty or contains no data rows.`);
      continue;
    }

    const fileHeaderRow = matrix[0] ?? [];
    const fileHeaders = fileHeaderRow.map((h) => cellText(h));
    const fileNormHeaders = fileHeaders.map(normalizeHeader);
    const fileHeaderSig = fileNormHeaders.join('|');

    if (canonicalHeaders.length === 0) {
      canonicalHeaders = fileHeaders;
      canonicalNorm = fileNormHeaders;
    }

    const canonicalHeaderSig = canonicalNorm.join('|');

    // Resolve column indexes per file using aliases so slightly different Outbound files align cleanly
    const colWh = findColIndex(fileNormHeaders, [
      'warehouseid',
      'warehouse_id',
      'warehouse',
      'fulfillment_center_id',
      'fc',
      'wh',
      'site',
      'facility',
    ]);
    const colProcess = findColIndex(fileNormHeaders, [
      'process',
      'process_name',
      'process_path',
      'activity',
      'operation',
    ]);
    const colTs = findColIndex(fileNormHeaders, [
      'timestamp',
      'pick_timestamp',
      'event_timestamp',
      'pick_time',
      'date_time',
      'datetime',
      'created_at',
      'transaction_date',
      'time',
      'date',
    ]);
    const colLoc = findColIndex(fileNormHeaders, [
      'locationid',
      'location',
      'pick_location',
      'source_location',
      'from_location',
      'bin_id',
      'bin',
      'scannable_id',
      'aisle',
    ]);
    const colAsin = findColIndex(fileNormHeaders, ['asin', 'item_asin', 'fnsku', 'sku', 'product_id']);
    const colRefType = findColIndex(fileNormHeaders, [
      'referenceidtype',
      'referencetype',
      'reference_type',
      'reference_id_type',
      'ref_id_type',
      'ref_type',
    ]);
    const colRefVal = findColIndex(fileNormHeaders, [
      'referenceidvalue',
      'referenceid',
      'order_id',
      'conceded_order_id',
      'reference_id_value',
      'ref_id_value',
      'ref_value',
      'reference_value',
      'reference_id',
      'customer_order_id',
      'orderid',
    ]);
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

    if (colTs === -1 || colRefVal === -1) {
      warnings.push(
        `File "${file.name}" may be missing timestamp or referenceIdValue columns.`,
      );
    }
    if (colWh === -1) {
      missingWarehouseCol = true;
      warnings.push(
        `File "${file.name}" has no warehouseId column — all rows were assigned to active branch ${targetWh}.`,
      );
    }

    const fileTsSamples = colTs !== -1 ? matrix.slice(1, 501).map((r) => r?.[colTs]) : [];
    const fileDateOrder = detectDateOrder(fileTsSamples);
    if (fileDateOrder === 'DMY') detectedDateOrder = 'DMY';

    const readCol = (rawRow: unknown[], colIdx: number): unknown => {
      if (colIdx === -1) return '';
      return rawRow[colIdx];
    };

    for (let r = 1; r < matrix.length; r++) {
      const rawRow = matrix[r];
      if (isRowBlank(rawRow)) continue;
      const firstCellNorm = normalizeHeader(rawRow[0]);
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
      if (colProcess !== -1 && process !== '' && !process.toLowerCase().includes('outbound')) {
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

      // Composite key matching ImportDialog.html:
      // warehouse|timestamp(0..19)|location(upper)|asin(upper)|referenceIdValue(lower)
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
