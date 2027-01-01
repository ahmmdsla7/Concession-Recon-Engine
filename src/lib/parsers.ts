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
import { formatDisplayDate, parseConcessionIsoDate, parseOutboundTimestamp } from './dateUtils';

export function classifyFileName(name: string): FileKind {
  return name.toLowerCase().includes('concession') ? 'concession' : 'outbound';
}

function readSheetMatrix(file: FilePayload): unknown[][] {
  const wb = XLSX.read(file.buffer, {
    type: 'array',
    cellDates: false,
    raw: true,
    dense: false,
  });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const ws = wb.Sheets[firstSheetName];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    raw: true,
    blankrows: false,
  });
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
  let skippedDup = 0;

  interface Candidate {
    row: ConcessionRow;
    isExisting: boolean;
  }

  const candidates: Candidate[] = existingRows.map((row) => ({ row, isExisting: true }));
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name));

  for (let fIdx = 0; fIdx < sortedFiles.length; fIdx++) {
    const file = sortedFiles[fIdx];
    onProgress?.(fIdx / Math.max(sortedFiles.length, 1), `Parsing Concession: ${file.name}`);

    const matrix = readSheetMatrix(file);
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
      const shipIso = parseConcessionIsoDate(rawDate);
      if (!shipIso) {
        skippedOld++;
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

  return {
    rows: keptRows,
    allBranchRows,
    stats: {
      kept: newlyKept,
      skippedWh,
      skippedOld,
      skippedDup,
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

  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name));
  let canonicalHeaders = [...existingCanonicalHeaders];
  let canonicalNorm = canonicalHeaders.map(normalizeHeader);

  const seenKeys = new Set<string>(existingRows.map((r) => r.dedupKey));
  const keptRows: OutboundRow[] = [...existingRows];

  for (let fIdx = 0; fIdx < sortedFiles.length; fIdx++) {
    const file = sortedFiles[fIdx];
    onProgress?.(fIdx / Math.max(sortedFiles.length, 1), `Parsing Outbound: ${file.name}`);

    const matrix = readSheetMatrix(file);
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

    // Align file columns to canonical headers from the first file
    const alignMap: number[] = canonicalNorm.map((cn, idx) => {
      if (!cn) return idx;
      const found = fileNormHeaders.indexOf(cn);
      return found;
    });

    const colWh = findColIndex(canonicalNorm, [
      'warehouseid',
      'warehouse_id',
      'warehouse',
      'fulfillment_center_id',
      'fc',
      'wh',
      'site',
      'facility',
    ]);
    const colProcess = findColIndex(canonicalNorm, [
      'process',
      'process_name',
      'process_path',
      'activity',
      'operation',
    ]);
    const colTs = findColIndex(canonicalNorm, [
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
    const colLoc = findColIndex(canonicalNorm, [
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
    const colAsin = findColIndex(canonicalNorm, ['asin', 'item_asin', 'fnsku', 'sku', 'product_id']);
    const colRefType = findColIndex(canonicalNorm, [
      'referenceidtype',
      'referencetype',
      'reference_type',
      'reference_id_type',
      'ref_id_type',
      'ref_type',
    ]);
    const colRefVal = findColIndex(canonicalNorm, [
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
    const colPicker = findColIndex(canonicalNorm, [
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
    const colOutboundExplicit = canonicalNorm.indexOf('outbound');
    const colQty = findColIndex(canonicalNorm, [
      'quantity',
      'picked_quantity',
      'pick_qty',
      'qty',
      'units',
      'amount',
    ]);

    if (colTs === -1 || colRefVal === -1) {
      warnings.push(
        `File "${file.name}" may be missing timestamp or referenceIdValue matching canonical headers.`,
      );
    }

    const readAligned = (rawRow: unknown[], canonIdx: number): unknown => {
      if (canonIdx === -1) return '';
      const srcIdx = alignMap[canonIdx];
      if (srcIdx === -1 || srcIdx === undefined) return '';
      return rawRow[srcIdx];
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

      const rawWh = colWh !== -1 ? cleanId(readAligned(rawRow, colWh)) : targetWh;
      const whNorm = normalizeBranchCode(rawWh);
      if (colWh !== -1 && whNorm !== targetWh) {
        skippedWh++;
        continue;
      }

      const process = colProcess !== -1 ? cellText(readAligned(rawRow, colProcess)) : '';
      if (colProcess !== -1 && process !== '' && !process.toLowerCase().includes('outbound')) {
        skippedProc++;
        continue;
      }

      const rawTs = readAligned(rawRow, colTs);
      const timestamp = parseOutboundTimestamp(rawTs) ?? '';

      const location = cellText(readAligned(rawRow, colLoc));
      const asin = cleanId(readAligned(rawRow, colAsin)).toUpperCase();
      const referenceIdType = cellText(readAligned(rawRow, colRefType));
      const referenceIdValue = cleanId(readAligned(rawRow, colRefVal));
      const picker = cellText(readAligned(rawRow, colPicker));
      const explicitOutbound =
        colOutboundExplicit !== -1 ? cellText(readAligned(rawRow, colOutboundExplicit)) : '';
      const quantity = cellText(readAligned(rawRow, colQty));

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
