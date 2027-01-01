import { cleanId, normalizeBranchCode, normalizeHeader, normalizeReason } from '../constants';
import type {
  BranchConfig,
  ConcessionRow,
  OutboundRow,
  ReadyBuilderRow,
  ReadyValidationRow,
  ReconOutput,
} from '../types';
import {
  extractOutboundDateOnly,
  formatDisplayDate,
  isoDateToEodEpochSec,
  isoDateToSortTs,
  literalTimestampToEpochSec,
  subtractOffsetWrapMidnight,
  timeToSeconds,
} from './dateUtils';

const UNMATCHED_PICK_SEC = 0;

/**
 * Exact port of processDailyData() from Code.gs.
 * Matches deduplicated Concession rows against Outbound logs by Order ID,
 * scoring +2 (exact uppercase ASIN) and +1 (Outbound ISO date === shipIso),
 * tie-breaking by smallest absolute diff vs shipIso EOD (23:59:59).
 */
export function processDailyData(
  branch: string,
  config: BranchConfig,
  concessions: ConcessionRow[],
  outbounds: OutboundRow[],
  onProgress?: (percent: number, message: string) => void,
): ReconOutput {
  const startedAt = performance.now();
  const targetWh = normalizeBranchCode(branch);
  const enabledSet = new Set(config.enabledReasons.map(normalizeReason));
  const selectedDaySet =
    config.selectedDaysMode === 'CUSTOM' ? new Set(config.selectedDays) : null;
  const offsetSeconds = Number.isFinite(config.pickOffsetSeconds)
    ? Math.max(0, Math.round(config.pickOffsetSeconds))
    : 10;

  onProgress?.(10, 'Indexing Outbound records for active branch...');

  // 1. Index Outbound by referenceIdValue (lowercase)
  const outboundByOrder = new Map<string, OutboundRow[]>();
  const totalOutbound = outbounds.length;
  for (let i = 0; i < totalOutbound; i++) {
    const ob = outbounds[i];
    if (normalizeBranchCode(ob.warehouse) !== targetWh) continue;
    const procNorm = normalizeHeader(ob.process);
    if (procNorm && !procNorm.includes('outbound')) continue;
    const refTypeNorm = normalizeHeader(ob.referenceIdType);
    if (refTypeNorm && !refTypeNorm.includes('customer_order')) continue;
    const key = cleanId(ob.referenceIdValue).toLowerCase();
    if (!key) continue;
    let bucket = outboundByOrder.get(key);
    if (!bucket) {
      bucket = [];
      outboundByOrder.set(key, bucket);
    }
    bucket.push(ob);

    if (i > 0 && i % 10000 === 0) {
      onProgress?.(10 + Math.round((i / totalOutbound) * 30), 'Indexing Outbound records...');
    }
  }

  onProgress?.(45, 'Filtering and deduplicating Concession rows...');

  // 2. Filter & deduplicate Concession by normalized Order ID (case-insensitive)
  let skippedMissingKey = 0;
  let filteredOutDays = 0;
  let filteredOutReasons = 0;
  let dedupedOrders = 0;

  const seenOrders = new Set<string>();
  const uniqueConcessions: ConcessionRow[] = [];

  for (let i = 0; i < concessions.length; i++) {
    const c = concessions[i];
    if (normalizeBranchCode(c.warehouseId) !== targetWh) continue;

    const orderId = cleanId(c.orderId);
    const asin = cleanId(c.asin).toUpperCase();
    if (!orderId || !asin) {
      skippedMissingKey++;
      continue;
    }

    if (selectedDaySet && !selectedDaySet.has(c.shipIso)) {
      filteredOutDays++;
      continue;
    }

    if (!enabledSet.has(normalizeReason(c.concessionReason))) {
      filteredOutReasons++;
      continue;
    }

    const normOrder = orderId.toLowerCase();
    const dedupKey = config.dedupMode === 'order-asin' ? `${normOrder}|${asin}` : normOrder;
    if (seenOrders.has(dedupKey)) {
      dedupedOrders++;
      continue;
    }
    seenOrders.add(dedupKey);
    uniqueConcessions.push(c);
  }

  onProgress?.(65, 'Matching orders and calculating pick timestamps...');

  // 3. Score & match each unique Order ID
  interface CombinedRecord {
    validation: ReadyValidationRow;
    builder: ReadyBuilderRow;
    daySortTs: number;
    pickSec: number;
  }

  const records: CombinedRecord[] = [];
  let matchedOutbound = 0;
  let missingOutbound = 0;
  let asinMismatchCount = 0;

  for (let i = 0; i < uniqueConcessions.length; i++) {
    const c = uniqueConcessions[i];
    const orderId = c.orderId.trim();
    const normOrder = orderId.toLowerCase();
    const asinUpper = c.asin.trim().toUpperCase();
    const displayDate = formatDisplayDate(c.shipIso) || c.shipDay;
    const daySortTs = isoDateToSortTs(c.shipIso);
    const shipEodEpoch = isoDateToEodEpochSec(c.shipIso);

    const candidates = outboundByOrder.get(normOrder);
    let best: OutboundRow | null = null;
    let bestScore = -1;
    let bestDiff = Number.POSITIVE_INFINITY;

    if (candidates && candidates.length > 0) {
      for (let j = 0; j < candidates.length; j++) {
        const cand = candidates[j];
        let score = 0;
        if (cand.asin.trim().toUpperCase() === asinUpper) score += 2;
        if (cand.timestamp.slice(0, 10) === c.shipIso) score += 1;

        const candEpoch = cand.timestamp ? literalTimestampToEpochSec(cand.timestamp) : 0;
        const diff = cand.timestamp ? Math.abs(candEpoch - shipEodEpoch) : Number.POSITIVE_INFINITY;

        if (score > bestScore || (score === bestScore && diff < bestDiff)) {
          best = cand;
          bestScore = score;
          bestDiff = diff;
        }
      }
    }

    const matched = best !== null;
    const asinMismatch = matched && bestScore < 2;
    if (matched) {
      matchedOutbound++;
      if (asinMismatch) asinMismatchCount++;
    } else {
      missingOutbound++;
    }

    const pickTimeRaw = best && best.timestamp.length >= 19 ? best.timestamp.slice(11, 19) : '';
    const hasPickTime = /^\d{2}:\d{2}:\d{2}$/.test(pickTimeRaw);
    const pickSec = hasPickTime ? timeToSeconds(pickTimeRaw) : UNMATCHED_PICK_SEC;
    const pickTimestamp = hasPickTime
      ? subtractOffsetWrapMidnight(pickTimeRaw, offsetSeconds)
      : '';

    const resolvedPicker = c.picker.trim();
    const resolvedOutbound = best ? extractOutboundDateOnly(best.outboundValue || best.timestamp) : '';
    const resolvedLocation = best ? best.location : '';
    const resolvedQuantity = best ? best.quantity.trim() : '';

    records.push({
      daySortTs,
      pickSec,
      validation: {
        date: displayDate,
        orderId,
        asin: asinUpper,
        product: c.product,
        concessionReason: c.concessionReason,
        picker: resolvedPicker,
        matched,
        asinMismatch,
        shipIso: c.shipIso,
        daySortTs,
        pickSec,
      },
      builder: {
        date: displayDate,
        orderId,
        asin: asinUpper,
        product: c.product,
        picker: resolvedPicker,
        outbound: resolvedOutbound,
        pickTimestamp,
        pickLocation: resolvedLocation,
        quantity: resolvedQuantity,
        matched,
        matchScore: matched ? bestScore : 0,
        asinMismatch,
        shipIso: c.shipIso,
        daySortTs,
        pickSec,
      },
    });

    if (i > 0 && i % 5000 === 0) {
      onProgress?.(65 + Math.round((i / uniqueConcessions.length) * 25), 'Matching orders...');
    }
  }

  onProgress?.(92, 'Sorting outputs and preparing tables...');

  // 4. Sort by daySortTs then pickSec (respecting SORT_DESCENDING)
  const dir = config.sortDescending ? -1 : 1;
  records.sort((a, b) => {
    if (a.daySortTs !== b.daySortTs) return (a.daySortTs - b.daySortTs) * dir;
    if (a.pickSec !== b.pickSec) return (a.pickSec - b.pickSec) * dir;
    return a.validation.orderId.localeCompare(b.validation.orderId);
  });

  const selectedDaysLabel =
    config.selectedDaysMode === 'ALL'
      ? 'ALL'
      : config.selectedDays.length === 0
        ? 'NONE'
        : [...config.selectedDays]
            .sort((a, b) => b.localeCompare(a))
            .map(formatDisplayDate)
            .join(', ');

  onProgress?.(100, 'Reconciliation complete');

  return {
    validation: records.map((r) => r.validation),
    builder: records.map((r) => r.builder),
    summary: {
      totalUniqueOrders: records.length,
      matchedOutbound,
      missingOutbound,
      asinMismatchCount,
      skippedMissingKey,
      filteredOutDays,
      filteredOutReasons,
      dedupedOrders,
      selectedDaysLabel,
      runAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - startedAt),
      branch: targetWh,
    },
  };
}
