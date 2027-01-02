import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { READY_BUILDER_HEADERS, READY_VALIDATION_HEADERS } from '../constants';
import { useI18n } from '../i18n';
import {
  claimCopyWithTransaction,
  makeCopyRowKey,
  subscribeToCopyLog,
  undoLastCopy,
  type CopyActor,
  type CopyUndoBatch,
} from '../lib/copyGuard';
import { extractOutboundDateOnly, formatDisplayDate } from '../lib/dateUtils';
import {
  builderToMatrix,
  copyTextToClipboard,
  downloadCombinedWorkbook,
  downloadTabCsv,
  downloadTabXlsx,
  matrixToTsv,
  validationToMatrix,
} from '../lib/exporter';
import type {
  CopyGuardRecord,
  OutputTab,
  ReadyBuilderRow,
  ReadyValidationRow,
  ReconOutput,
} from '../types';
import { CopyGuardModal, type DuplicateItem } from './CopyGuardModal';

interface ResultsStepProps {
  branch: string;
  output: ReconOutput | null;
  copyWithHeaders: boolean;
  missingOnly: boolean;
  hasRawFiles: boolean;
  copyActor: CopyActor;
  canUseCloudCopy: boolean;
  onChangeMissingOnly: (val: boolean) => void;
  onNotifyCopy: (text: string, kind?: 'success' | 'error') => void;
}

type SortKey =
  | 'date'
  | 'orderId'
  | 'asin'
  | 'product'
  | 'picker'
  | 'outbound'
  | 'pickTimestamp'
  | 'pickLocation'
  | 'quantity'
  | 'concessionReason';

type SortState = { key: SortKey; dir: 'asc' | 'desc' } | null;

const PAGE_SIZE = 100;

const HEADER_TO_SORT_KEY: Record<string, SortKey> = {
  Date: 'date',
  'Order ID': 'orderId',
  ASIN: 'asin',
  Product: 'product',
  Picker: 'picker',
  Outbound: 'outbound',
  'Pick Timestamp': 'pickTimestamp',
  'Pick Location': 'pickLocation',
  Quantity: 'quantity',
  'Concession Reason': 'concessionReason',
};

function compareValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function getBuilderSortVal(r: ReadyBuilderRow, key: SortKey): string | number {
  switch (key) {
    case 'date':
      return r.daySortTs * 100000 + r.pickSec;
    case 'outbound':
      return r.matched ? r.outbound : '';
    case 'pickTimestamp':
      return r.pickTimestamp || '';
    case 'pickLocation':
      return r.pickLocation || '';
    case 'quantity':
      return r.quantity === '' ? Number.POSITIVE_INFINITY : Number(r.quantity) || 0;
    case 'orderId':
      return r.orderId;
    case 'asin':
      return r.asin;
    case 'product':
      return r.product;
    case 'picker':
      return r.picker;
    default:
      return '';
  }
}

function getValidationSortVal(r: ReadyValidationRow, key: SortKey): string | number {
  switch (key) {
    case 'date':
      return r.daySortTs * 100000 + r.pickSec;
    case 'orderId':
      return r.orderId;
    case 'asin':
      return r.asin;
    case 'product':
      return r.product;
    case 'picker':
      return r.picker;
    case 'concessionReason':
      return r.concessionReason;
    default:
      return '';
  }
}

export function ResultsStep({
  branch,
  output,
  copyWithHeaders,
  missingOnly,
  hasRawFiles,
  copyActor,
  canUseCloudCopy,
  onChangeMissingOnly,
  onNotifyCopy,
}: ResultsStepProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<OutputTab>('builder');
  const [query, setQuery] = useState('');
  const [pickerFilter, setPickerFilter] = useState('ALL');
  const [mismatchOnly, setMismatchOnly] = useState(false);
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const [copiedCount, setCopiedCount] = useState<number | null>(null);
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [copyLog, setCopyLog] = useState<Map<string, CopyGuardRecord>>(() => new Map());
  const [copyOffline, setCopyOffline] = useState(!canUseCloudCopy);
  const [copyLogLoading, setCopyLogLoading] = useState(canUseCloudCopy);
  const [copyLogError, setCopyLogError] = useState<string | null>(null);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyModalDuplicates, setCopyModalDuplicates] = useState<DuplicateItem[]>([]);
  const [copyModalNewKeys, setCopyModalNewKeys] = useState<Set<string>>(() => new Set());
  const [lastUndoBatch, setLastUndoBatch] = useState<CopyUndoBatch | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [copyConflictWarning, setCopyConflictWarning] = useState<string | null>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  // Realtime subscription to 7-day copy guard log so duplicate list is always up to date before clicks
  useEffect(() => {
    const unsub = subscribeToCopyLog(branch, activeTab, canUseCloudCopy, (state) => {
      setCopyLog(state.records);
      setCopyOffline(state.offlineMode);
      setCopyLogLoading(state.loading);
      setCopyLogError(state.error ?? null);
    });
    return () => {
      unsub();
    };
  }, [branch, activeTab, canUseCloudCopy]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, query, pickerFilter, missingOnly, mismatchOnly, output, sort]);

  useEffect(() => {
    setSort(null);
    setCopyModalOpen(false);
  }, [activeTab]);

  useEffect(() => {
    setPickerFilter('ALL');
    setMismatchOnly(false);
    setCopyConflictWarning(null);
  }, [output]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setExportOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const uniquePickers = useMemo(() => {
    if (!output) return [];
    const set = new Set<string>();
    for (const r of output.builder) {
      const p = r.picker.trim();
      if (p) set.add(p);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [output]);

  const filteredValidation = useMemo(() => {
    if (!output) return [];
    const q = query.trim().toLowerCase();
    const list = output.validation.filter((row) => {
      if (missingOnly && row.matched) return false;
      if (mismatchOnly && !row.asinMismatch) return false;
      if (pickerFilter !== 'ALL' && row.picker.trim() !== pickerFilter) return false;
      if (!q) return true;
      return (
        row.orderId.toLowerCase().includes(q) ||
        row.asin.toLowerCase().includes(q) ||
        row.product.toLowerCase().includes(q) ||
        row.picker.toLowerCase().includes(q) ||
        row.concessionReason.toLowerCase().includes(q)
      );
    });
    if (!sort) return list;
    const mul = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort(
      (a, b) => compareValues(getValidationSortVal(a, sort.key), getValidationSortVal(b, sort.key)) * mul,
    );
  }, [output, query, pickerFilter, missingOnly, mismatchOnly, sort]);

  const filteredBuilder = useMemo(() => {
    if (!output) return [];
    const q = query.trim().toLowerCase();
    const list = output.builder.filter((row) => {
      if (missingOnly && row.matched) return false;
      if (mismatchOnly && !row.asinMismatch) return false;
      if (pickerFilter !== 'ALL' && row.picker.trim() !== pickerFilter) return false;
      if (!q) return true;
      return (
        row.orderId.toLowerCase().includes(q) ||
        row.asin.toLowerCase().includes(q) ||
        row.product.toLowerCase().includes(q) ||
        row.picker.toLowerCase().includes(q) ||
        row.pickLocation.toLowerCase().includes(q)
      );
    });
    if (!sort) return list;
    const mul = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort(
      (a, b) => compareValues(getBuilderSortVal(a, sort.key), getBuilderSortVal(b, sort.key)) * mul,
    );
  }, [output, query, pickerFilter, missingOnly, mismatchOnly, sort]);

  const activeCount =
    activeTab === 'validation' ? filteredValidation.length : filteredBuilder.length;
  const totalPages = Math.max(1, Math.ceil(activeCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;

  const pageValidation = filteredValidation.slice(startIdx, startIdx + PAGE_SIZE);
  const pageBuilder = filteredBuilder.slice(startIdx, startIdx + PAGE_SIZE);

  const executeCopyRows = useCallback(
    async (includeKeys: Set<string> | null, expectedNewKeys: Set<string>) => {
      if (!output) return;
      const targetValidation =
        includeKeys === null
          ? filteredValidation
          : filteredValidation.filter((r) => includeKeys.has(makeCopyRowKey(r.orderId, r.asin)));
      const targetBuilder =
        includeKeys === null
          ? filteredBuilder
          : filteredBuilder.filter((r) => includeKeys.has(makeCopyRowKey(r.orderId, r.asin)));
      const targetCount = activeTab === 'validation' ? targetValidation.length : targetBuilder.length;
      if (targetCount === 0) return;

      const matrix =
        activeTab === 'validation'
          ? validationToMatrix(targetValidation, copyWithHeaders)
          : builderToMatrix(targetBuilder, copyWithHeaders);

      // Write clipboard directly from user gesture before awaiting Firestore transactions
      const ok = await copyTextToClipboard(matrixToTsv(matrix));
      if (!ok) {
        onNotifyCopy(t('Could not write to clipboard.', 'مقدرش أنسخ للحافظة.'), 'error');
        return;
      }

      setCopyModalOpen(false);
      setCopiedCount(targetCount);
      setTimeout(() => setCopiedCount(null), 1800);

      const rowRefs = (activeTab === 'validation' ? targetValidation : targetBuilder).map((r) => ({
        orderId: r.orderId,
        asin: r.asin,
      }));

      const txRes = await claimCopyWithTransaction({
        branch,
        listType: activeTab,
        rows: rowRefs,
        expectedNewKeys,
        actor: copyActor,
        cloudAllowed: canUseCloudCopy,
      });

      setCopyLog(txRes.records);
      setCopyOffline(txRes.offlineMode);
      setLastUndoBatch(txRes.undoBatch);

      const warningParts: string[] = [];
      if (txRes.cloudWriteFailed) {
        warningParts.push(
          t(
            'Copied locally, but failed to save to cloud — teammates may not see this copy.',
            'اتنسخ محلي بس، بس فشل الحفظ على السحابة — زمايلك ممكن مايشوفوش النسخ ده.',
          ),
        );
      }
      if (txRes.conflicts.length > 0) {
        const who = Array.from(
          new Set(txRes.conflicts.map((c) => c.copiedByName || c.copiedByEmail || 'teammate')),
        ).join(', ');
        const affectedItems = txRes.conflicts
          .map((c) => `${c.orderId} (${c.asin})`)
          .join(', ');
        warningParts.push(
          t(
            `Heads up: ${txRes.conflicts.length} row(s) were just claimed by ${who}: ${affectedItems}`,
            `خلي بالك: في ${txRes.conflicts.length} صف اتنسخوا لسه حالا عن طريق ${who}: ${affectedItems}`,
          ),
        );
      }

      if (warningParts.length > 0) {
        const fullWarning = warningParts.join(' · ');
        setCopyConflictWarning(fullWarning);
        onNotifyCopy(fullWarning, 'error');
      } else {
        setCopyConflictWarning(null);
        const offlineNote = txRes.offlineMode
          ? t(' (local only — teammates not checked)', ' (على جهازك بس — مراجعناش زمايلك)')
          : '';
        onNotifyCopy(
          copyWithHeaders
            ? t(
                `Copied ${targetCount} rows with headers${offlineNote}.`,
                `اتنسخ ${targetCount} صف بالعناوين${offlineNote}.`,
              )
            : t(`Copied ${targetCount} rows${offlineNote}.`, `اتنسخ ${targetCount} صف${offlineNote}.`),
        );
      }
    },
    [
      output,
      activeTab,
      filteredValidation,
      filteredBuilder,
      copyWithHeaders,
      branch,
      copyActor,
      canUseCloudCopy,
      onNotifyCopy,
      t,
    ],
  );

  const handleCopy = useCallback(() => {
    if (!output || activeCount === 0 || copyLogLoading) return;
    const activeRows = activeTab === 'validation' ? filteredValidation : filteredBuilder;
    const dupMap = new Map<string, DuplicateItem>();
    const newKeys = new Set<string>();

    for (const r of activeRows) {
      const key = makeCopyRowKey(r.orderId, r.asin);
      const existing = copyLog.get(key);
      if (existing) {
        if (!dupMap.has(key)) {
          dupMap.set(key, { key, orderId: r.orderId, asin: r.asin, record: existing });
        }
      } else {
        newKeys.add(key);
      }
    }

    if (dupMap.size > 0) {
      setCopyModalDuplicates(Array.from(dupMap.values()));
      setCopyModalNewKeys(newKeys);
      setCopyModalOpen(true);
      return;
    }

    void executeCopyRows(null, newKeys);
  }, [
    output,
    activeCount,
    copyLogLoading,
    activeTab,
    filteredValidation,
    filteredBuilder,
    copyLog,
    executeCopyRows,
  ]);

  const handleUndoCopy = useCallback(async () => {
    if (!lastUndoBatch || undoBusy) return;
    setUndoBusy(true);
    try {
      const res = await undoLastCopy(lastUndoBatch, canUseCloudCopy);
      setCopyLog(res.records);
      setCopyOffline(res.offlineMode);
      setLastUndoBatch(null);
      if (res.cloudWriteFailed) {
        const msg = t(
          'Undid locally, but failed to update cloud — teammates may still see your previous copy.',
          'اتراجعنا محلي بس، بس فشل تحديث التراجع على السحابة — زمايلك ممكن يفضلوا شايفين النسخة القديمة.',
        );
        setCopyConflictWarning(msg);
        onNotifyCopy(msg, 'error');
      } else {
        setCopyConflictWarning(null);
        onNotifyCopy(
          t(
            `Undid last copy (${res.restored} restored${res.skipped > 0 ? `, ${res.skipped} kept` : ''}).`,
            `اتراجعنا عن آخر نسخ (${res.restored} اتشال${res.skipped > 0 ? `، ${res.skipped} اتساب عشان غيرك نسخه بعدك` : ''}).`,
          ),
        );
      }
    } catch {
      const msg = t(
        'Failed to undo last copy on cloud — please try again.',
        'مقدرناش نتراجع عن آخر نسخ على السحابة — جرّب تاني.',
      );
      setCopyConflictWarning(msg);
      onNotifyCopy(msg, 'error');
    } finally {
      setUndoBusy(false);
    }
  }, [lastUndoBatch, undoBusy, canUseCloudCopy, onNotifyCopy, t]);

  // Shortcut: Ctrl/Cmd + Shift + C copies active table when results exist
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        if (!output || activeCount === 0 || copyLogLoading) return;
        e.preventDefault();
        void handleCopy();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCopy, output, activeCount, copyLogLoading]);

  function toggleSort(key: SortKey) {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  }

  async function handleCopySingleCell(cellKey: string, value: string) {
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedCellKey(cellKey);
      setTimeout(() => setCopiedCellKey((cur) => (cur === cellKey ? null : cur)), 1100);
    }
  }

  function renderSortHeader(header: string) {
    const key = HEADER_TO_SORT_KEY[header];
    const isActive = sort?.key === key;
    const alignEnd = header === 'Quantity';
    return (
      <th
        key={header}
        className={`px-3 py-2.5 whitespace-nowrap sticky top-0 z-10 bg-[#F7F8FA] border-b border-[#D7DDE2] ${
          alignEnd ? 'text-end' : 'text-start'
        }`}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={`group inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide transition-colors ${
            isActive ? 'text-[#0F1111]' : 'text-[#565959] hover:text-[#0F1111]'
          } ${alignEnd ? 'flex-row-reverse' : ''}`}
        >
          <span>{header}</span>
          {isActive ? (
            sort.dir === 'asc' ? (
              <ArrowUp className="w-3 h-3 text-[#E47911] shrink-0" aria-hidden="true" />
            ) : (
              <ArrowDown className="w-3 h-3 text-[#E47911] shrink-0" aria-hidden="true" />
            )
          ) : (
            <ArrowUpDown
              className="w-3 h-3 opacity-0 group-hover:opacity-60 shrink-0 transition-opacity"
              aria-hidden="true"
            />
          )}
        </button>
      </th>
    );
  }

  if (!output) {
    return (
      <section className="card-surface rounded-lg px-6 py-20 text-center">
        <div className="mx-auto w-11 h-11 rounded-lg bg-[#F4F6F8] border border-[#E2E6EA] flex items-center justify-center mb-3.5">
          <FileSpreadsheet className="w-5 h-5 text-[#565959]" aria-hidden="true" />
        </div>
        <h2 className="text-[15px] font-semibold text-[#0F1111] mb-1">
          {hasRawFiles
            ? t('Files ready to reconcile', 'الملفات جاهزة للمطابقة')
            : t('No results yet', 'لسه مفيش نتايج')}
        </h2>
        <p className="text-xs sm:text-[13px] text-[#565959] max-w-md mx-auto">
          {hasRawFiles
            ? t(
                'Pick the days you need above and press Run (or Ctrl+Enter).',
                'اختار الأيام اللي عايزها فوق ودوس تشغيل (أو Ctrl+Enter).',
              )
            : t(
                'Upload your Concession and Outbound files above, then click Run.',
                'ارفع ملفات الـ Concession والـ Outbound فوق وبعدين دوس تشغيل.',
              )}
        </p>
      </section>
    );
  }

  const { summary } = output;
  const asinMismatchCount = summary.asinMismatchCount ?? 0;
  const hasActiveFilters =
    query.trim() !== '' || pickerFilter !== 'ALL' || missingOnly || mismatchOnly;
  const canUndoHere =
    lastUndoBatch !== null &&
    lastUndoBatch.branch === branch &&
    lastUndoBatch.listType === activeTab;

  return (
    <section className="card-surface rounded-lg overflow-hidden">
      {/* Compact Toolbar */}
      <div className="px-4 py-3 border-b border-[#EAEDED] flex flex-wrap items-center justify-between gap-3 bg-white">
        {/* Left: Output Switch + Inline Stats */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div
            className="inline-flex rounded-md border border-[#D7DDE2] bg-[#F3F5F7] p-0.5 shrink-0"
            role="tablist"
            aria-label={t('Output table', 'الجدول الناتج')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'builder'}
              onClick={() => setActiveTab('builder')}
              className={`h-7 px-3 text-xs rounded-sm transition-colors whitespace-nowrap ${
                activeTab === 'builder'
                  ? 'bg-white text-[#0F1111] font-semibold shadow-2xs border border-[#D7DDE2]'
                  : 'text-[#565959] hover:text-[#0F1111] border border-transparent'
              }`}
            >
              {t('Pick Details', 'تفاصيل السحب')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'validation'}
              onClick={() => setActiveTab('validation')}
              className={`h-7 px-3 text-xs rounded-sm transition-colors whitespace-nowrap ${
                activeTab === 'validation'
                  ? 'bg-white text-[#0F1111] font-semibold shadow-2xs border border-[#D7DDE2]'
                  : 'text-[#565959] hover:text-[#0F1111] border border-transparent'
              }`}
            >
              {t('Review Sheet', 'شيت المراجعة')}
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#565959] whitespace-nowrap">
            <span>
              <strong className="text-[#0F1111] tabular-nums">{summary.totalUniqueOrders}</strong>{' '}
              {t('orders', 'طلب')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#067D62] tabular-nums">{summary.matchedOutbound}</strong>{' '}
              {t('matched', 'مطابق')}
            </span>
            {summary.missingOutbound > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    onChangeMissingOnly(!missingOnly);
                    if (!missingOnly) setMismatchOnly(false);
                  }}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
                    missingOnly
                      ? 'bg-[#FFF3F0] text-[#B12704] font-semibold ring-1 ring-[#F5C2C7]'
                      : 'text-[#B12704] hover:bg-[#FFF3F0]'
                  }`}
                >
                  <strong className="tabular-nums">{summary.missingOutbound}</strong>
                  <span>{t('missing', 'ناقص')}</span>
                </button>
              </>
            )}
            {asinMismatchCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setMismatchOnly((v) => !v);
                    if (!mismatchOnly) onChangeMissingOnly(false);
                  }}
                  title={t(
                    'Matched Order ID only — ASIN differs from Outbound',
                    'تطابق بالـ Order ID بس — الـ ASIN مختلف عن Outbound',
                  )}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
                    mismatchOnly
                      ? 'bg-[#FEF3C7] text-[#92400E] font-semibold ring-1 ring-[#FCD34D]'
                      : 'text-[#92400E] hover:bg-[#FFFBEB]'
                  }`}
                >
                  <strong className="tabular-nums">{asinMismatchCount}</strong>
                  <span>{t('ASIN mismatch', 'ASIN مختلف')}</span>
                </button>
              </>
            )}
            {summary.dedupedOrders > 0 && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline text-[#7B8289] tabular-nums">
                  {summary.dedupedOrders} {t('deduped', 'مكرر اتشال')}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right: Picker Filter + Search + Copy + Export */}
        <div className="flex flex-wrap items-center gap-2">
          {uniquePickers.length > 1 && (
            <select
              value={pickerFilter}
              onChange={(e) => setPickerFilter(e.target.value)}
              aria-label={t('Filter by picker', 'تصفية بالـ Picker')}
              className="h-8 px-2.5 text-xs bg-white border border-[#D7DDE2] hover:border-[#B5BEC6] rounded-md font-mono text-[#0F1111] focus:outline-none focus:border-[#E47911] transition-colors"
              dir="ltr"
            >
              <option value="ALL">{t('All pickers', 'كل الـ Pickers')}</option>
              {uniquePickers.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#565959] absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search Order ID, ASIN...', 'بحث...')}
              className="w-40 sm:w-48 h-8 ps-8 pe-7 text-xs bg-white border border-[#D7DDE2] hover:border-[#B5BEC6] rounded-md focus:outline-none focus:border-[#E47911] transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('Clear search', 'مسح البحث')}
                className="absolute end-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[#888C8C] hover:text-[#0F1111]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {canUndoHere && (
            <button
              type="button"
              disabled={undoBusy}
              onClick={() => void handleUndoCopy()}
              title={t('Undo your last copy', 'تراجع عن آخر نسخ عملته')}
              className="h-8 px-2.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#FFF3F0] hover:border-[#F5C2C7] text-[#B12704] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Undo copy', 'تراجع عن النسخ')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={activeCount === 0 || copyLogLoading}
            onClick={handleCopy}
            title={
              copyLogLoading
                ? t('Loading copy log...', 'بيحمّل سجل النسخ...')
                : copyWithHeaders
                  ? t('Copy with headers (Ctrl+Shift+C)', 'نسخ بالعناوين (Ctrl+Shift+C)')
                  : t('Copy without headers (Ctrl+Shift+C)', 'نسخ من غير عناوين (Ctrl+Shift+C)')
            }
            className={`h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
              copiedCount !== null
                ? 'bg-[#067D62] text-white'
                : 'bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111]'
            }`}
          >
            {copiedCount !== null ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(`Copied ${copiedCount}`, `اتنسخ ${copiedCount}`)}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {copyLogLoading ? t('Loading...', 'بيحمّل...') : t('Copy', 'نسخ')}
                </span>
              </>
            )}
          </button>

          <div className="relative" ref={exportRef}>
            <button
              type="button"
              disabled={activeCount === 0}
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              className="h-8 px-2.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Export', 'تصدير')}</span>
              <ChevronDown className="w-3 h-3 text-[#565959]" aria-hidden="true" />
            </button>

            {exportOpen && (
              <div className="absolute end-0 mt-1.5 w-44 bg-white border border-[#D7DDE2] rounded-lg shadow-lg py-1 z-30 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    downloadTabCsv(activeTab, branch, filteredValidation, filteredBuilder);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start hover:bg-[#F3F5F7] text-[#0F1111]"
                >
                  {t('CSV (current tab)', 'CSV (الجدول ده)')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTabXlsx(activeTab, branch, filteredValidation, filteredBuilder);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start hover:bg-[#F3F5F7] text-[#0F1111]"
                >
                  {t('Excel (current tab)', 'Excel (الجدول ده)')}
                </button>
                <div className="my-1 border-t border-[#EAEDED]" />
                <button
                  type="button"
                  onClick={() => {
                    downloadCombinedWorkbook(output, branch);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start hover:bg-[#F3F5F7] text-[#0F1111] font-medium"
                >
                  {t('Both Sheets (.xlsx)', 'الشيتين مع بعض (.xlsx)')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Offline, Error, or Conflict Copy Guard Notice */}
      {(copyOffline || copyConflictWarning || copyLogError) && (
        <div
          className={`px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
            copyConflictWarning || copyLogError
              ? 'bg-[#FFF5F5] border-[#F5C2C7] text-[#B12704]'
              : 'bg-[#FFF8EB] border-[#F0D194] text-[#7A4F01]'
          }`}
        >
          <span className="break-words">
            {copyConflictWarning ||
              (copyLogError
                ? t(
                    `Could not load cloud copy log — using local log (teammates’ copies are not checked).`,
                    `مقدرناش نحمّل سجل النسخ من السحابة — شغالين بالسجل المحلي (مراجعناش نسخ زمايلك).`,
                  )
                : t(
                    'Copy guard is local (offline or signed out) — teammates’ copies in the last 7 days are not checked.',
                    'سجل النسخ شغال محلي بس (أوفلاين أو مش مسجل دخول) — مراجعناش نسخ زمايلك في آخر 7 أيام.',
                  ))}
          </span>
          {copyConflictWarning && (
            <button
              type="button"
              onClick={() => setCopyConflictWarning(null)}
              aria-label={t('Dismiss', 'اقفل')}
              className="p-0.5 hover:opacity-75"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Scrollable Table with Sticky Header */}
      <div className="overflow-auto max-h-[calc(100vh-285px)] min-h-[260px]">
        {activeTab === 'builder' ? (
          <table className="w-full text-xs border-collapse min-w-[860px]">
            <thead>
              <tr>{READY_BUILDER_HEADERS.map(renderSortHeader)}</tr>
            </thead>
            <tbody className="divide-y divide-[#EFF2F4]">
              {pageBuilder.map((row) => {
                const orderCellKey = `b-o-${row.orderId}-${row.asin}`;
                const asinCellKey = `b-a-${row.orderId}-${row.asin}`;
                return (
                  <tr
                    key={`${row.orderId}-${row.asin}`}
                    className={`transition-colors ${
                      !row.matched
                        ? 'bg-[#FFF5F3] hover:bg-[#FFECE8]'
                        : row.asinMismatch
                          ? 'bg-[#FFFBEB] hover:bg-[#FEF3C7]'
                          : 'hover:bg-[#F7F9FB]'
                    }`}
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-[#0F1111]" dir="ltr">
                      {formatDisplayDate(row.shipIso) || row.date}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      <button
                        type="button"
                        onClick={() => void handleCopySingleCell(orderCellKey, row.orderId)}
                        title={t('Click to copy Order ID', 'دوس عشان تنسخ Order ID')}
                        className="inline-flex items-center gap-1 hover:text-[#007185] transition-colors"
                      >
                        <span>{row.orderId}</span>
                        {copiedCellKey === orderCellKey && (
                          <Check className="w-3 h-3 text-[#067D62]" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      <button
                        type="button"
                        onClick={() => void handleCopySingleCell(asinCellKey, row.asin)}
                        title={t('Click to copy ASIN', 'دوس عشان تنسخ ASIN')}
                        className="inline-flex items-center gap-1 hover:text-[#007185] transition-colors"
                      >
                        <span>{row.asin}</span>
                        {copiedCellKey === asinCellKey && (
                          <Check className="w-3 h-3 text-[#067D62]" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 max-w-[270px] truncate text-[#0F1111]" title={row.product}>
                      {row.product}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      {row.picker || '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums" dir="ltr">
                      {row.matched ? (
                        extractOutboundDateOnly(row.outbound)
                      ) : (
                        <span className="text-[#B12704] font-medium">{t('Missing', 'ناقص')}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono tabular-nums text-[#0F1111]" dir="ltr">
                      {row.pickTimestamp || '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      {row.pickLocation || '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-end font-mono tabular-nums text-[#0F1111]" dir="ltr">
                      {row.quantity || '—'}
                    </td>
                  </tr>
                );
              })}
              {pageBuilder.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs text-[#565959]">
                    {t('No matching rows.', 'مفيش صفوف مطابقة.')}{' '}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setPickerFilter('ALL');
                          setMismatchOnly(false);
                          onChangeMissingOnly(false);
                        }}
                        className="text-[#007185] hover:underline font-medium ms-1"
                      >
                        {t('Reset filters', 'شيل الفلاتر')}
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs border-collapse min-w-[740px]">
            <thead>
              <tr>{READY_VALIDATION_HEADERS.map(renderSortHeader)}</tr>
            </thead>
            <tbody className="divide-y divide-[#EFF2F4]">
              {pageValidation.map((row) => {
                const orderCellKey = `v-o-${row.orderId}-${row.asin}`;
                const asinCellKey = `v-a-${row.orderId}-${row.asin}`;
                return (
                  <tr
                    key={`${row.orderId}-${row.asin}`}
                    className={`transition-colors ${
                      !row.matched
                        ? 'bg-[#FFF5F3] hover:bg-[#FFECE8]'
                        : row.asinMismatch
                          ? 'bg-[#FFFBEB] hover:bg-[#FEF3C7]'
                          : 'hover:bg-[#F7F9FB]'
                    }`}
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-[#0F1111]" dir="ltr">
                      {formatDisplayDate(row.shipIso) || row.date}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      <button
                        type="button"
                        onClick={() => void handleCopySingleCell(orderCellKey, row.orderId)}
                        title={t('Click to copy Order ID', 'دوس عشان تنسخ Order ID')}
                        className="inline-flex items-center gap-1 hover:text-[#007185] transition-colors"
                      >
                        <span>{row.orderId}</span>
                        {copiedCellKey === orderCellKey && (
                          <Check className="w-3 h-3 text-[#067D62]" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      <button
                        type="button"
                        onClick={() => void handleCopySingleCell(asinCellKey, row.asin)}
                        title={t('Click to copy ASIN', 'دوس عشان تنسخ ASIN')}
                        className="inline-flex items-center gap-1 hover:text-[#007185] transition-colors"
                      >
                        <span>{row.asin}</span>
                        {copiedCellKey === asinCellKey && (
                          <Check className="w-3 h-3 text-[#067D62]" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 max-w-[300px] truncate text-[#0F1111]" title={row.product}>
                      {row.product}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-[#0F1111]" dir="ltr">
                      {row.concessionReason}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                      {row.picker || '—'}
                    </td>
                  </tr>
                );
              })}
              {pageValidation.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-[#565959]">
                    {t('No matching rows.', 'مفيش صفوف مطابقة.')}{' '}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setPickerFilter('ALL');
                          setMismatchOnly(false);
                          onChangeMissingOnly(false);
                        }}
                        className="text-[#007185] hover:underline font-medium ms-1"
                      >
                        {t('Reset filters', 'شيل الفلاتر')}
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination only when needed */}
      {totalPages > 1 && (
        <div className="px-4 py-2.5 border-t border-[#EAEDED] bg-[#FAFAFB] flex items-center justify-between text-xs text-[#565959]">
          <span className="tabular-nums">
            {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, activeCount)} / {activeCount}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={t('Previous page', 'الصفحة السابقة')}
              className="h-7 w-7 rounded-md bg-white border border-[#D7DDE2] inline-flex items-center justify-center hover:bg-[#F3F5F7] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
            </button>
            <span className="px-1.5 tabular-nums text-[#0F1111]">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label={t('Next page', 'الصفحة التالية')}
              className="h-7 w-7 rounded-md bg-white border border-[#D7DDE2] inline-flex items-center justify-center hover:bg-[#F3F5F7] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </button>
          </div>
        </div>
      )}
      <CopyGuardModal
        open={copyModalOpen}
        duplicates={copyModalDuplicates}
        newCount={copyModalNewKeys.size}
        offlineMode={copyOffline}
        onCopyNewOnly={() => void executeCopyRows(new Set(copyModalNewKeys), new Set(copyModalNewKeys))}
        onCopyAll={() => void executeCopyRows(null, new Set(copyModalNewKeys))}
        onCopyWithSelectedDuplicates={(selectedKeys) => {
          const combined = new Set(copyModalNewKeys);
          selectedKeys.forEach((k) => combined.add(k));
          void executeCopyRows(combined, new Set(copyModalNewKeys));
        }}
        onCancel={() => setCopyModalOpen(false)}
      />
    </section>
  );
}
