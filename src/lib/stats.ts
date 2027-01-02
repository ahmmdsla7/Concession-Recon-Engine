import * as XLSX from 'xlsx';
import { cleanId, CORE_REASON_SET, normalizeBranchCode, normalizeReason } from '../constants';
import type {
  BranchStatsStore,
  ConcessionRow,
  ReconOutput,
  StatsLedgerEntry,
  UploadBatchLog,
} from '../types';
import {
  detectDateOrder,
  formatDisplayDate,
  getTodayCairoIso,
  parseConcessionIsoDate,
} from './dateUtils';
import { parseConcessionFiles } from './parsers';

export type StatsRange = 'all' | '30d' | '7d' | 'month';
export type StatsReasonScope = 'all' | 'core';

export interface MonthOption {
  /** Format "YYYY-MM", e.g. "2026-12". */
  key: string;
  label: string;
  count: number;
}

export function formatMonthLabel(monthKey: string, lang: 'en' | 'ar' = 'en'): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!m) return monthKey;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return monthKey;
  }
}

export function extractAvailableMonths(
  entries: StatsLedgerEntry[],
  lang: 'en' | 'ar' = 'en',
): MonthOption[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.shipIso)) {
      const ym = e.shipIso.slice(0, 7);
      counts.set(ym, (counts.get(ym) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, count]) => ({
      key,
      label: formatMonthLabel(key, lang),
      count,
    }));
}

export function createEmptyBranchStats(seededVersion?: number): BranchStatsStore {
  return {
    entries: [],
    duplicatesSkipped: 0,
    updatedAt: '',
    uploadLogs: [],
    ...(seededVersion !== undefined ? { seededVersion } : {}),
  };
}

export function cleanProductTitle(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s.toLowerCase() === 'null') return '';
  return s;
}

/**
 * Deterministic key: branch + Order ID + ASIN (no date).
 * Same Order ID with a different ASIN is NOT a duplicate.
 * When the same branch+OrderID+ASIN appears with multiple dates, the earliest date is kept.
 */
export function buildStatsDedupKey(
  row: Pick<ConcessionRow, 'warehouseId' | 'shipIso' | 'orderId' | 'asin' | 'fingerprint'>,
): string {
  const wh = normalizeBranchCode(row.warehouseId);
  const orderId = cleanId(row.orderId).toLowerCase();
  const asin = cleanId(row.asin).toUpperCase();

  if (orderId && asin) {
    return `${wh}|${orderId}|${asin}`;
  }
  return `${wh}|fp:${row.fingerprint}`;
}

export interface MergeStatsResult {
  store: BranchStatsStore;
  added: number;
  skippedDup: number;
  enriched: number;
  dateConflicts: number;
  batchLog?: UploadBatchLog;
}

export function createBatchId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `b_${Date.now()}_${rand}`;
}

export function detectDateConflicts(entries: StatsLedgerEntry[]): number {
  const datesByOrderAsin = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!e.orderId || !e.asin || !e.shipIso) continue;
    const k = `${e.orderId.toLowerCase()}|${e.asin.toUpperCase()}`;
    let set = datesByOrderAsin.get(k);
    if (!set) {
      set = new Set<string>();
      datesByOrderAsin.set(k, set);
    }
    set.add(e.shipIso);
  }
  let conflicts = 0;
  for (const set of datesByOrderAsin.values()) {
    if (set.size > 1) conflicts++;
  }
  return conflicts;
}

export function mergeIntoStatsLedger(
  existing: BranchStatsStore,
  incomingRows: ConcessionRow[],
  branch: string,
  options?: {
    isSample?: boolean;
    fileName?: string;
    batchId?: string;
    recordLog?: boolean;
  },
): MergeStatsResult {
  const targetWh = normalizeBranchCode(branch);
  const isSample = Boolean(options?.isSample);
  const nowIso = new Date().toISOString();
  const batchId = options?.batchId || (isSample ? undefined : createBatchId());

  const realEntries = existing.entries.filter((entry) => !entry.isSample);
  // If user already has real branch history, never pollute it with sample data.
  if (isSample && realEntries.length > 0) {
    return {
      store: { ...existing, entries: realEntries },
      added: 0,
      skippedDup: 0,
      enriched: 0,
      dateConflicts: 0,
    };
  }

  const byKey = new Map<string, StatsLedgerEntry>();
  const existingDatesByOrderAsin = new Map<string, Set<string>>();
  for (const entry of realEntries) {
    byKey.set(entry.key, { ...entry });
    if (entry.orderId && entry.asin && entry.shipIso) {
      const oa = `${entry.orderId.toLowerCase()}|${entry.asin.toUpperCase()}`;
      let set = existingDatesByOrderAsin.get(oa);
      if (!set) {
        set = new Set<string>();
        existingDatesByOrderAsin.set(oa, set);
      }
      set.add(entry.shipIso);
    }
  }

  let added = 0;
  let skippedDup = 0;
  let enriched = 0;
  let dateConflicts = 0;

  for (const row of incomingRows) {
    if (normalizeBranchCode(row.warehouseId) !== targetWh) continue;
    const key = buildStatsDedupKey(row);
    const current = byKey.get(key);
    if (current) {
      let didEnrich = false;
      const incomingIso = String(row.shipIso ?? '').trim();
      if (incomingIso && current.shipIso && incomingIso !== current.shipIso) {
        dateConflicts++;
        if (incomingIso < current.shipIso) {
          current.shipIso = incomingIso;
          didEnrich = true;
        }
      } else if (incomingIso && !current.shipIso) {
        current.shipIso = incomingIso;
        didEnrich = true;
      }
      const incomingPicker = row.picker.trim();
      const incomingProduct = cleanProductTitle(row.product);
      const incomingReason = row.concessionReason.trim();
      if (!current.picker && incomingPicker) {
        current.picker = incomingPicker;
        didEnrich = true;
      }
      if (!cleanProductTitle(current.product) && incomingProduct) {
        current.product = incomingProduct;
        didEnrich = true;
      }
      if (!current.concessionReason && incomingReason) {
        current.concessionReason = incomingReason;
        didEnrich = true;
      }
      if (didEnrich) enriched++;
      skippedDup++;
      continue;
    }

    const orderId = cleanId(row.orderId);
    const asin = cleanId(row.asin).toUpperCase();
    const shipIso = row.shipIso.trim();
    if (orderId && asin && shipIso) {
      const oa = `${orderId.toLowerCase()}|${asin}`;
      const seenDates = existingDatesByOrderAsin.get(oa);
      if (seenDates && !seenDates.has(shipIso)) {
        dateConflicts++;
        seenDates.add(shipIso);
      } else if (!seenDates) {
        existingDatesByOrderAsin.set(oa, new Set([shipIso]));
      }
    }

    byKey.set(key, {
      key,
      warehouseId: targetWh,
      shipIso,
      orderId,
      asin,
      product: cleanProductTitle(row.product),
      concessionReason: row.concessionReason.trim(),
      picker: row.picker.trim(),
      isSample: isSample || undefined,
      batchId: row.sourceFile.endsWith('_history_2026') ? undefined : batchId,
      firstSeenAt: nowIso,
    });
    added++;
  }

  let batchLog: UploadBatchLog | undefined;
  const prevLogs = Array.isArray(existing.uploadLogs) ? existing.uploadLogs : [];
  let nextLogs = prevLogs;
  if (!isSample && options?.recordLog && batchId && (added > 0 || skippedDup > 0)) {
    const safeName = (options.fileName || 'Concession upload').slice(0, 160);
    batchLog = {
      batchId,
      fileName: safeName,
      branchCode: targetWh,
      addedCount: added,
      duplicateCount: skippedDup,
      enrichedCount: enriched,
      dateConflictCount: dateConflicts,
      uploadedAt: nowIso,
      status: 'active',
    };
    nextLogs = [batchLog, ...prevLogs].slice(0, 50);
  }

  return {
    store: {
      entries: Array.from(byKey.values()),
      duplicatesSkipped: existing.duplicatesSkipped + skippedDup,
      updatedAt: nowIso,
      uploadLogs: nextLogs,
      ...(existing.seededVersion !== undefined ? { seededVersion: existing.seededVersion } : {}),
    },
    added,
    skippedDup,
    enriched,
    dateConflicts,
    batchLog,
  };
}

/**
 * Safely merges legacy date-suffixed duplicates sharing the same branch+OrderID+ASIN key,
 * keeping the earliest shipIso date and enriching empty picker/product/reason fields.
 */
export function consolidateStatsDuplicates(
  existing: BranchStatsStore,
  branch: string,
): { store: BranchStatsStore; mergedCount: number } {
  const wh = normalizeBranchCode(branch);
  const byKey = new Map<string, StatsLedgerEntry>();
  let mergedCount = 0;
  let keyChanged = false;

  for (const entry of existing.entries) {
    const newKey = buildStatsDedupKey({
      warehouseId: entry.warehouseId || wh,
      shipIso: entry.shipIso,
      orderId: entry.orderId,
      asin: entry.asin,
      fingerprint: entry.key,
    });
    if (newKey !== entry.key) keyChanged = true;

    const prev = byKey.get(newKey);
    if (!prev) {
      byKey.set(newKey, { ...entry, key: newKey, warehouseId: normalizeBranchCode(entry.warehouseId || wh) });
      continue;
    }
    mergedCount++;
    const incIso = String(entry.shipIso ?? '').trim();
    if (incIso && (!prev.shipIso || incIso < prev.shipIso)) {
      prev.shipIso = incIso;
    }
    if (!prev.picker && entry.picker.trim()) prev.picker = entry.picker.trim();
    if (!cleanProductTitle(prev.product) && cleanProductTitle(entry.product)) {
      prev.product = cleanProductTitle(entry.product);
    }
    if (!prev.concessionReason && entry.concessionReason.trim()) {
      prev.concessionReason = entry.concessionReason.trim();
    }
    if (entry.firstSeenAt && (!prev.firstSeenAt || entry.firstSeenAt < prev.firstSeenAt)) {
      prev.firstSeenAt = entry.firstSeenAt;
    }
    if (!prev.batchId && entry.batchId) prev.batchId = entry.batchId;
  }

  if (mergedCount === 0 && !keyChanged) {
    return { store: existing, mergedCount: 0 };
  }

  return {
    store: {
      ...existing,
      entries: Array.from(byKey.values()),
      duplicatesSkipped: existing.duplicatesSkipped + mergedCount,
      updatedAt: new Date().toISOString(),
    },
    mergedCount,
  };
}

/** Removes all ledger entries introduced by a specific upload batch and marks its log undone. */
export function undoBatchFromStatsLedger(
  existing: BranchStatsStore,
  batchId: string,
): { store: BranchStatsStore; removedCount: number } {
  const kept = existing.entries.filter((e) => e.batchId !== batchId);
  const removedCount = existing.entries.length - kept.length;
  const nextLogs = (existing.uploadLogs ?? []).map((log) =>
    log.batchId === batchId ? { ...log, status: 'undone' as const } : log,
  );
  return {
    store: {
      ...existing,
      entries: kept,
      uploadLogs: nextLogs,
      updatedAt: new Date().toISOString(),
    },
    removedCount,
  };
}

/**
 * Parses either a headerless 9-column Ready_Builder CSV/Excel archive
 * (Date, Order ID, ASIN, Product, Picker, ...) or a standard Concession file
 * directly into ConcessionRow items for Stats import.
 */
export function parseStatsHistoryFile(
  buffer: ArrayBuffer,
  fileName: string,
  branch: string,
): { rows: ConcessionRow[]; skippedInvalidDate: number } {
  const targetWh = normalizeBranchCode(branch);
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false, raw: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return { rows: [], skippedInvalidDate: 0 };
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    raw: true,
    blankrows: false,
  });
  if (matrix.length === 0) return { rows: [], skippedInvalidDate: 0 };

  const firstRowText = (matrix[0] ?? []).map((v) => String(v ?? '').toLowerCase()).join('|');
  const hasStandardHeaders =
    firstRowText.includes('warehouse_id') ||
    firstRowText.includes('conceded_order_id') ||
    firstRowText.includes('concession_reason') ||
    firstRowText.includes('ship_day');

  if (hasStandardHeaders) {
    const parsed = parseConcessionFiles(
      [{ name: fileName, buffer }],
      targetWh,
      9999,
      [],
    );
    return {
      rows: parsed.allBranchRows,
      skippedInvalidDate: parsed.stats.skippedInvalidDate ?? 0,
    };
  }

  // Headerless 9-column Ready_Builder format
  const hasHeader =
    firstRowText.includes('order id') ||
    (firstRowText.includes('asin') && firstRowText.includes('picker'));
  const startRow = hasHeader ? 1 : 0;
  const dateOrder = detectDateOrder(matrix.slice(startRow, startRow + 500).map((r) => r?.[0]));

  const rows: ConcessionRow[] = [];
  let skippedInvalidDate = 0;
  for (let i = startRow; i < matrix.length; i++) {
    const r = matrix[i];
    if (!r || r.length < 3) continue;
    const shipIso = parseConcessionIsoDate(r[0], dateOrder);
    if (!shipIso) {
      skippedInvalidDate++;
      continue;
    }
    const orderId = cleanId(r[1]);
    const asin = cleanId(r[2]).toUpperCase();
    if (!orderId && !asin) continue;
    const product = cleanProductTitle(r[3]);
    const picker = String(r[4] ?? '').trim();
    rows.push({
      fingerprint: `hist|${targetWh}|${shipIso}|${orderId}|${asin}`,
      warehouseId: targetWh,
      shipIso,
      shipDay: formatDisplayDate(shipIso),
      orderId,
      asin,
      product,
      concessionReason: '',
      picker,
      quantity: '',
      sourceFile: fileName,
    });
  }
  return { rows, skippedInvalidDate };
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export interface PickerStat {
  picker: string;
  count: number;
  sharePct: number;
  topReason: string;
}

export interface ProductStat {
  asin: string;
  product: string;
  count: number;
  sharePct: number;
  pickersCount: number;
}

export interface ReasonStat {
  reason: string;
  count: number;
  sharePct: number;
}

export interface DailyStat {
  iso: string;
  display: string;
  count: number;
}

export interface BranchStatsSummary {
  totalLines: number;
  uniqueOrders: number;
  linesPerOrder: number;
  uniquePickers: number;
  uniqueProducts: number;
  daysCovered: number;
  repeatAsinCount: number;
  peakDay: DailyStat | null;
  matchRatePct: number | null;
  missingRatePct: number | null;
  topPickers: PickerStat[];
  topProducts: ProductStat[];
  topReasons: ReasonStat[];
  dailyTrend: DailyStat[];
  filteredEntriesCount: number;
  allTimeLines: number;
  hasSampleOnly: boolean;
  scopedEntries: StatsLedgerEntry[];
}

export function computeBranchStats(
  entries: StatsLedgerEntry[],
  range: StatsRange,
  latestOutput?: ReconOutput | null,
  monthKey?: string | null,
  reasonScope: StatsReasonScope = 'all',
  coreReasonSet: Set<string> = CORE_REASON_SET,
): BranchStatsSummary {
  const reasonFiltered =
    reasonScope === 'core'
      ? entries.filter((e) => coreReasonSet.has(normalizeReason(e.concessionReason)))
      : entries;

  const allDates = reasonFiltered
    .map((e) => e.shipIso)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => b.localeCompare(a));

  const anchorIso = allDates[0] || getTodayCairoIso();
  const cutoffIso =
    range === '7d'
      ? shiftIsoDate(anchorIso, -6)
      : range === '30d'
        ? shiftIsoDate(anchorIso, -29)
        : null;

  const scoped =
    range === 'month' && monthKey
      ? reasonFiltered.filter((e) => e.shipIso && e.shipIso.startsWith(`${monthKey}-`))
      : cutoffIso
        ? reasonFiltered.filter((e) => e.shipIso && e.shipIso >= cutoffIso)
        : reasonFiltered;

  const totalLines = scoped.length;
  const orderSet = new Set<string>();
  const dayMap = new Map<string, number>();

  const pickerMap = new Map<string, { count: number; reasons: Map<string, number> }>();
  const productMap = new Map<string, { product: string; count: number; pickers: Set<string> }>();
  const reasonMap = new Map<string, { label: string; count: number }>();

  for (const e of scoped) {
    if (e.orderId) orderSet.add(e.orderId.toLowerCase());
    if (e.shipIso) dayMap.set(e.shipIso, (dayMap.get(e.shipIso) ?? 0) + 1);

    const pickerKey = e.picker.trim();
    if (pickerKey) {
      let bucket = pickerMap.get(pickerKey);
      if (!bucket) {
        bucket = { count: 0, reasons: new Map<string, number>() };
        pickerMap.set(pickerKey, bucket);
      }
      bucket.count++;
      const rLabel = e.concessionReason.trim();
      if (rLabel) {
        bucket.reasons.set(rLabel, (bucket.reasons.get(rLabel) ?? 0) + 1);
      }
    }

    const asinKey = e.asin.trim().toUpperCase();
    const cleanedProd = cleanProductTitle(e.product);
    if (asinKey) {
      let pBucket = productMap.get(asinKey);
      if (!pBucket) {
        pBucket = { product: cleanedProd || asinKey, count: 0, pickers: new Set<string>() };
        productMap.set(asinKey, pBucket);
      } else if ((!pBucket.product || pBucket.product === asinKey) && cleanedProd) {
        pBucket.product = cleanedProd;
      }
      pBucket.count++;
      if (pickerKey) pBucket.pickers.add(pickerKey.toLowerCase());
    }

    const reasonRaw = e.concessionReason.trim() || 'Unspecified';
    const rNorm = normalizeReason(reasonRaw);
    const existingReason = reasonMap.get(rNorm);
    if (existingReason) existingReason.count++;
    else reasonMap.set(rNorm, { label: reasonRaw, count: 1 });
  }

  const pct = (count: number) => (totalLines > 0 ? Math.round((count / totalLines) * 1000) / 10 : 0);

  const topPickers: PickerStat[] = Array.from(pickerMap.entries())
    .map(([picker, data]) => {
      let topReason = '';
      let maxR = 0;
      for (const [r, c] of data.reasons.entries()) {
        if (c > maxR) {
          maxR = c;
          topReason = r;
        }
      }
      return {
        picker,
        count: data.count,
        sharePct: pct(data.count),
        topReason,
      };
    })
    .sort((a, b) => b.count - a.count || a.picker.localeCompare(b.picker));

  const topProducts: ProductStat[] = Array.from(productMap.entries())
    .map(([asin, data]) => ({
      asin,
      product: data.product,
      count: data.count,
      sharePct: pct(data.count),
      pickersCount: data.pickers.size,
    }))
    .sort((a, b) => b.count - a.count || a.product.localeCompare(b.product))
    .slice(0, 15);

  const topReasons: ReasonStat[] = Array.from(reasonMap.values())
    .map((r) => ({
      reason: r.label,
      count: r.count,
      sharePct: pct(r.count),
    }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  const dailyTrend: DailyStat[] = Array.from(dayMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([iso, count]) => ({
      iso,
      display: formatDisplayDate(iso),
      count,
    }));

  let peakDay: DailyStat | null = null;
  for (const d of dailyTrend) {
    if (!peakDay || d.count > peakDay.count) peakDay = d;
  }

  let repeatAsinCount = 0;
  for (const p of productMap.values()) {
    if (p.count >= 2) repeatAsinCount++;
  }

  const outTotal = latestOutput?.summary.totalUniqueOrders ?? 0;
  const matchRatePct =
    outTotal > 0 && latestOutput
      ? Math.round((latestOutput.summary.matchedOutbound / outTotal) * 1000) / 10
      : null;
  const missingRatePct =
    outTotal > 0 && latestOutput
      ? Math.round((latestOutput.summary.missingOutbound / outTotal) * 1000) / 10
      : null;

  return {
    totalLines,
    uniqueOrders: orderSet.size,
    linesPerOrder: orderSet.size > 0 ? Math.round((totalLines / orderSet.size) * 100) / 100 : 0,
    uniquePickers: pickerMap.size,
    uniqueProducts: productMap.size,
    daysCovered: dayMap.size,
    repeatAsinCount,
    peakDay,
    matchRatePct,
    missingRatePct,
    topPickers,
    topProducts,
    topReasons,
    dailyTrend,
    filteredEntriesCount: scoped.length,
    allTimeLines: entries.length,
    hasSampleOnly: entries.length > 0 && entries.every((e) => Boolean(e.isSample)),
    scopedEntries: scoped,
  };
}

function escapeCsv(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadBranchStatsCsv(
  branch: string,
  rangeLabel: string,
  summary: BranchStatsSummary,
): void {
  const lines: string[][] = [
    ['Branch Stats', branch, 'Period', rangeLabel],
    ['Unique Concession Lines', String(summary.totalLines)],
    ['Unique Orders', String(summary.uniqueOrders)],
    ['Affected Pickers', String(summary.uniquePickers)],
    ['Affected Products (ASINs)', String(summary.uniqueProducts)],
    ['Days Covered', String(summary.daysCovered)],
    ['Repeat Products (>=2)', String(summary.repeatAsinCount)],
    [],
    ['Top Pickers'],
    ['Rank', 'Picker', 'Concessions', 'Share %', 'Top Reason'],
    ...summary.topPickers.map((p, i) => [
      String(i + 1),
      p.picker,
      String(p.count),
      `${p.sharePct}%`,
      p.topReason,
    ]),
    [],
    ['Top Products'],
    ['Rank', 'ASIN', 'Product', 'Concessions', 'Share %', 'Pickers'],
    ...summary.topProducts.map((p, i) => [
      String(i + 1),
      p.asin,
      p.product,
      String(p.count),
      `${p.sharePct}%`,
      String(p.pickersCount),
    ]),
    [],
    ['Concession Reasons'],
    ['Reason', 'Concessions', 'Share %'],
    ...summary.topReasons.map((r) => [r.reason, String(r.count), `${r.sharePct}%`]),
    [],
    ['Daily Trend'],
    ['Date', 'ISO Date', 'Concessions'],
    ...summary.dailyTrend.map((d) => [d.display, d.iso, String(d.count)]),
  ];

  const safeRange = rangeLabel.replace(/[^A-Za-z0-9_-]+/g, '_');
  const csv = '\uFEFF' + lines.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Stats_${branch}_${safeRange}_${getTodayCairoIso()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
