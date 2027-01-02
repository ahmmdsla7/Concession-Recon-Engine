export type StepId = 'import' | 'control' | 'results';

export type FileKind = 'concession' | 'outbound';

export type OutputTab = 'validation' | 'builder';

export interface BranchConfig {
  sortDescending: boolean;
  pickOffsetSeconds: number;
  daysPickerLimit: number;
  /** Enabled reason strings (matched after normalization). */
  enabledReasons: string[];
  /** Optional custom reasons added by the operator (or auto-detected) beyond the 33 built-in items. */
  customReasons: string[];
  /** Custom Core reasons list defined by the operator; defaults to DEFAULT_ENABLED_REASONS when omitted. */
  coreReasons?: string[];
  /** Built-in reasons removed/hidden by the operator for this branch. */
  hiddenReasons?: string[];
  /** Auto-detected reasons not yet reviewed/acknowledged by the operator (displayed with "New" badge). */
  newReasons?: string[];
  /** 'ALL' or explicit array of selected ISO dates (YYYY-MM-DD). */
  selectedDaysMode: 'ALL' | 'CUSTOM';
  selectedDays: string[];
  /** Include header row when copying TSV. */
  copyWithHeaders: boolean;
  /** Deduplication rule is locked to 'order-asin' (Order ID + ASIN). */
  dedupMode?: 'order-asin';
  /** Internal schema marker so legacy placeholder reason lists migrate to Code.gs exact list. */
  reasonsSchemaVersion?: number;
  /** Internal marker so saved configs migrate copyWithHeaders default to false once. */
  copyHeadersDefaultVersion?: number;
}

export interface ConcessionRow {
  /** Normalized fingerprint for identical-row deduplication. */
  fingerprint: string;
  warehouseId: string;
  /** ISO date YYYY-MM-DD in Africa/Cairo context. */
  shipIso: string;
  /** Display date "MMM dd, yyyy". */
  shipDay: string;
  orderId: string;
  asin: string;
  product: string;
  concessionReason: string;
  picker: string;
  quantity: string;
  /** Source file name for traceability. */
  sourceFile: string;
}

export interface OutboundRow {
  /** Composite key: warehouse|timestamp(0..19)|location|asin|referenceIdValue(lowercase). */
  dedupKey: string;
  warehouse: string;
  process: string;
  /** Literal "YYYY-MM-DD HH:MM:SS". */
  timestamp: string;
  location: string;
  asin: string;
  referenceIdType: string;
  referenceIdValue: string;
  picker: string;
  /** Explicit outbound column value if present in source, else literal timestamp. */
  outboundValue: string;
  quantity: string;
  sourceFile: string;
}

export interface ConcessionImportStats {
  kept: number;
  skippedWh: number;
  skippedOld: number;
  skippedInvalidDate?: number;
  skippedDup: number;
  missingWarehouseCol?: boolean;
  detectedDateOrder?: 'MDY' | 'DMY';
}

export interface OutboundImportStats {
  kept: number;
  skippedWh: number;
  skippedProc: number;
  skippedDup: number;
  missingWarehouseCol?: boolean;
  detectedDateOrder?: 'MDY' | 'DMY';
}

export interface ImportLogEntry {
  id: string;
  kind: FileKind;
  fileNames: string[];
  importedAt: string;
  stats: ConcessionImportStats | OutboundImportStats;
}

export interface RawConcessionStore {
  rows: ConcessionRow[];
  statsHistory: ImportLogEntry[];
  updatedAt: string;
}

export interface RawOutboundStore {
  rows: OutboundRow[];
  canonicalHeaders: string[];
  statsHistory: ImportLogEntry[];
  updatedAt: string;
}

export interface ReadyValidationRow {
  date: string;
  orderId: string;
  asin: string;
  product: string;
  concessionReason: string;
  picker: string;
  /** Internal metadata for filtering/sorting (not exported in TSV/CSV/XLSX). */
  matched: boolean;
  asinMismatch?: boolean;
  shipIso: string;
  daySortTs: number;
  pickSec: number;
}

export interface ReadyBuilderRow {
  date: string;
  orderId: string;
  asin: string;
  product: string;
  picker: string;
  outbound: string;
  pickTimestamp: string;
  pickLocation: string;
  quantity: string;
  /** Internal metadata for filtering/sorting (not exported in TSV/CSV/XLSX). */
  matched: boolean;
  matchScore: number;
  asinMismatch?: boolean;
  shipIso: string;
  daySortTs: number;
  pickSec: number;
}

export interface ReconSummary {
  totalUniqueOrders: number;
  matchedOutbound: number;
  missingOutbound: number;
  asinMismatchCount?: number;
  skippedMissingKey: number;
  filteredOutDays: number;
  filteredOutReasons: number;
  dedupedOrders: number;
  selectedDaysLabel: string;
  runAt: string;
  durationMs: number;
  branch: string;
}

export interface ReconOutput {
  validation: ReadyValidationRow[];
  builder: ReadyBuilderRow[];
  summary: ReconSummary;
}

export interface StatsLedgerEntry {
  /** Deterministic dedup key: warehouse|orderId(lower)|asin(upper) (no date — earliest date kept). */
  key: string;
  warehouseId: string;
  shipIso: string;
  orderId: string;
  asin: string;
  product: string;
  concessionReason: string;
  picker: string;
  isSample?: boolean;
  batchId?: string;
  firstSeenAt: string;
}

export interface UploadBatchLog {
  batchId: string;
  fileName: string;
  branchCode: string;
  addedCount: number;
  duplicateCount: number;
  enrichedCount: number;
  dateConflictCount: number;
  uploadedAt: string;
  status: 'active' | 'undone';
}

export interface BranchStatsStore {
  entries: StatsLedgerEntry[];
  duplicatesSkipped: number;
  updatedAt: string;
  seededVersion?: number;
  uploadLogs?: UploadBatchLog[];
}

export interface BranchState {
  branch: string;
  config: BranchConfig;
  rawConcession: RawConcessionStore;
  rawOutbound: RawOutboundStore;
  output: ReconOutput | null;
  statsStore: BranchStatsStore;
}

export interface BranchSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  branch: string;
  config: BranchConfig;
  rawConcession: RawConcessionStore;
  rawOutbound: RawOutboundStore;
  output: ReconOutput | null;
  statsStore?: BranchStatsStore;
}

export interface DayOption {
  iso: string;
  display: string;
  count: number;
}

export interface FilePayload {
  name: string;
  buffer: ArrayBuffer;
  kindOverride?: FileKind;
}

export type WorkerRequest =
  | {
      id: string;
      type: 'import';
      branch: string;
      daysPickerLimit: number;
      files: FilePayload[];
      existingConcessions: ConcessionRow[];
      existingOutbounds: OutboundRow[];
      existingOutboundHeaders: string[];
    }
  | {
      id: string;
      type: 'reconcile';
      branch: string;
      config: BranchConfig;
      concessions: ConcessionRow[];
      outbounds: OutboundRow[];
    };

export interface FileDetectionEntry {
  name: string;
  kind: FileKind | 'rejected';
  reasonEn?: string;
  reasonAr?: string;
  missing?: string[];
}

export interface CopyGuardRecord {
  key: string;
  orderId: string;
  asin: string;
  listType: OutputTab;
  copiedByUid: string;
  copiedByName: string;
  copiedByEmail: string;
  copiedAtMs: number;
  previous?: {
    copiedByUid: string;
    copiedByName: string;
    copiedByEmail: string;
    copiedAtMs: number;
  } | null;
}

export interface ImportWorkerResult {
  concessions: ConcessionRow[];
  concessionStatsRows: ConcessionRow[];
  concessionStatsByBranch?: Record<string, ConcessionRow[]>;
  detectedBranches?: string[];
  outbounds: OutboundRow[];
  outboundHeaders: string[];
  concessionStats: ConcessionImportStats | null;
  outboundStats: OutboundImportStats | null;
  concessionFiles: string[];
  outboundFiles: string[];
  rejectedFiles: FileDetectionEntry[];
  warnings: string[];
  fileDetections: FileDetectionEntry[];
}

export type WorkerResponse =
  | { id: string; type: 'progress'; percent: number; message: string }
  | { id: string; type: 'import-done'; result: ImportWorkerResult }
  | { id: string; type: 'reconcile-done'; result: ReconOutput }
  | { id: string; type: 'error'; message: string };
