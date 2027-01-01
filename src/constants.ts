import type { BranchConfig, RawConcessionStore, RawOutboundStore } from './types';

export const APP_TIMEZONE = 'Africa/Cairo';

export const CONFIG_DEFAULTS = {
  SORT_DESCENDING: false,
  PICK_OFFSET_SECONDS: 10,
  DAYS_PICKER_LIMIT: 7,
} as const;

export const DEFAULT_BRANCH = 'QCA4';

export const PRESET_BRANCHES = ['QCA4', 'QCA2', 'QCA3', 'QCD5', 'OCE2', 'QCD7', 'QCD9'] as const;

/**
 * 14 Core fulfillment & picking-attributable concession reasons enabled by default.
 * Matched against imported rows using normalized comparison (trim, lowercase, collapse spaces).
 */
export const DEFAULT_ENABLED_REASONS: readonly string[] = [
  'Missing item',
  'Wrong item sent',
  'Damaged item',
  'Expired item',
  'Short dated item',
  'Defective item',
  'Missing parts or accessories',
  'Wrong quantity',
  'Leaking or spilled',
  'Melted item',
  'Spoiled or rotten',
  'Crushed or bruised',
  'Broken or opened seal',
  'Temperature issue (warm/thawed)',
] as const;

/**
 * Exact 33 concession reasons (14 Core + 19 Extended).
 * Operators can also toggle any item, add custom reasons, or one-click sync
 * unrecognized reason strings detected inside imported Concession files.
 */
export const ALL_REASONS: readonly string[] = [
  ...DEFAULT_ENABLED_REASONS,
  'Moldy item',
  'Poor quality',
  'Incorrect weight or size',
  'Inaccurate website description',
  'Product damaged, shipping box OK',
  'Product and shipping box damaged',
  'Wrong substitute item',
  'Unwanted substitution',
  'Duplicate item sent',
  'Package never arrived',
  'Delivered to wrong address',
  'Late delivery',
  'Missed delivery window',
  'Driver or courier issue',
  'Customer refused delivery',
  'Ordered by mistake',
  'No longer needed',
  'Better price available',
  'Other / Unspecified',
] as const;

export const CORE_REASON_SET = new Set(DEFAULT_ENABLED_REASONS.map(normalizeReason));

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
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function normalizeReason(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^\w]/g, '');
}

export function createDefaultConfig(): BranchConfig {
  return {
    sortDescending: CONFIG_DEFAULTS.SORT_DESCENDING,
    pickOffsetSeconds: CONFIG_DEFAULTS.PICK_OFFSET_SECONDS,
    daysPickerLimit: CONFIG_DEFAULTS.DAYS_PICKER_LIMIT,
    enabledReasons: [...DEFAULT_ENABLED_REASONS],
    customReasons: [],
    selectedDaysMode: 'ALL',
    selectedDays: [],
    copyWithHeaders: true,
  };
}

export function createEmptyRawConcession(): RawConcessionStore {
  return { rows: [], statsHistory: [], updatedAt: '' };
}

export function createEmptyRawOutbound(): RawOutboundStore {
  return { rows: [], canonicalHeaders: [], statsHistory: [], updatedAt: '' };
}
