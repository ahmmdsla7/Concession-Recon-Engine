import type { BranchConfig, RawConcessionStore, RawOutboundStore } from './types';

export const APP_TIMEZONE = 'Africa/Cairo';

export const REASONS_SCHEMA_VERSION = 2;
export const COPY_HEADERS_DEFAULT_VERSION = 1;

export const CONFIG_DEFAULTS = {
  SORT_DESCENDING: false,
  PICK_OFFSET_SECONDS: 10,
  DAYS_PICKER_LIMIT: 7,
} as const;

export const DEFAULT_BRANCH = 'QCA3';

export const PRESET_BRANCHES = [
  'QCA3',
  'QCA4',
  'QCD5',
  'QGA2',
  'QJB1',
  'QMA3',
  'QMA4',
  'QMA7',
  'QMA8',
  'QMB1',
  'QMK2',
  'QMK6',
] as const;

/**
 * Exact 33 concession reasons from Code.gs CONFIG.ALL_REASONS.
 */
export const ALL_REASONS: readonly string[] = [
  'wrong_item_switcheroo',
  'defective_item_in_shipment',
  'item_missing',
  'switcheroo',
  'damaged_item_by_shipper',
  'item_not_compatible',
  'item_performance_sub_expectation',
  'wrong_item',
  'missed_edd',
  'UNWANTEDIT',
  'undeliverable_return',
  'damaged_item_undetermined_cause',
  'bad_missed_edd',
  'item_received_but_materially_different',
  'expiration_date_problem',
  'delivered_not_received',
  'not_delivered',
  'Different from what was ordered',
  'CustomerReturn',
  'Performance or quality not adequate',
  'Different from website description',
  'Incompatible or not useful for intended purpose',
  'Missed estimated delivery date',
  'part_missing',
  'Defective/Does not work properly',
  'Missing parts or accessories',
  'Damaged during shipping',
  'No longer needed/wanted',
  'No reason given',
  'MissedFulfillmentPromise',
  'returns_related_delay',
  'ShippingAddressUndeliverable',
  'Too large',
] as const;

/**
 * Exact 14 Core enabled concession reasons from Code.gs CONFIG.DEFAULT_ENABLED_REASONS.
 */
export const DEFAULT_ENABLED_REASONS: readonly string[] = [
  'wrong_item_switcheroo',
  'defective_item_in_shipment',
  'item_missing',
  'switcheroo',
  'damaged_item_by_shipper',
  'item_not_compatible',
  'wrong_item',
  'damaged_item_undetermined_cause',
  'item_received_but_materially_different',
  'Different from what was ordered',
  'Different from website description',
  'Incompatible or not useful for intended purpose',
  'Defective/Does not work properly',
  'Damaged during shipping',
] as const;

export const CORE_REASON_SET = new Set(DEFAULT_ENABLED_REASONS.map(normalizeReason));

export function resolveCoreReasons(coreReasons?: readonly string[]): string[] {
  return Array.isArray(coreReasons) ? [...coreReasons] : [...DEFAULT_ENABLED_REASONS];
}

export function resolveCoreReasonSet(coreReasons?: readonly string[]): Set<string> {
  return new Set(resolveCoreReasons(coreReasons).map(normalizeReason));
}

export const READY_VALIDATION_HEADERS = [
  'Date',
  'Order ID',
  'ASIN',
  'Product',
  'Concession Reason',
  'Picker',
] as const;

export const READY_BUILDER_HEADERS = [
  'Date',
  'Order ID',
  'ASIN',
  'Product',
  'Picker',
  'Outbound',
  'Pick Timestamp',
  'Pick Location',
  'Quantity',
] as const;

export function normalizeBranchCode(raw: string): string {
  return String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

/** Exact port of cleanId_ from ImportDialog.html / Code.gs. */
export function cleanId(v: unknown): string {
  return String(v ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\s+/g, '');
}

export function normalizeReason(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Exact port of normHeader / normalizeKey_ from ImportDialog.html / Code.gs. */
export function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export function createDefaultConfig(): BranchConfig {
  return {
    sortDescending: CONFIG_DEFAULTS.SORT_DESCENDING,
    pickOffsetSeconds: CONFIG_DEFAULTS.PICK_OFFSET_SECONDS,
    daysPickerLimit: CONFIG_DEFAULTS.DAYS_PICKER_LIMIT,
    enabledReasons: [...DEFAULT_ENABLED_REASONS],
    customReasons: [],
    coreReasons: [...DEFAULT_ENABLED_REASONS],
    hiddenReasons: [],
    newReasons: [],
    selectedDaysMode: 'ALL',
    selectedDays: [],
    copyWithHeaders: false,
    dedupMode: 'order-asin',
    reasonsSchemaVersion: REASONS_SCHEMA_VERSION,
    copyHeadersDefaultVersion: COPY_HEADERS_DEFAULT_VERSION,
  };
}

export function createEmptyRawConcession(): RawConcessionStore {
  return { rows: [], statsHistory: [], updatedAt: '' };
}

export function createEmptyRawOutbound(): RawOutboundStore {
  return { rows: [], canonicalHeaders: [], statsHistory: [], updatedAt: '' };
}
