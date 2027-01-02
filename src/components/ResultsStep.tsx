import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { READY_BUILDER_HEADERS, READY_VALIDATION_HEADERS } from '../constants';
import { useI18n } from '../i18n';
import { useSound } from '../sound';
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
import { GlassSelect } from './GlassSelect';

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
  const { play: playSound } = useSound();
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
        playSound('duplicate');
        onNotifyCopy(fullWarning, 'error');
      } else {
        setCopyConflictWarning(null);
        playSound('copy');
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
      playSound,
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
          dupMap.set(key, {
            key,
            orderId: r.orderId,
            asin: r.asin,
            product: r.product,
            record: existing,
          });
        }
      } else {
        newKeys.add(key);
      }
    }

    if (dupMap.size > 0) {
      setCopyModalDuplicates(Array.from(dupMap.values()));
      setCopyModalNewKeys(newKeys);
      setCopyModalOpen(true);
      playSound('duplicate');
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
    playSound,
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
        playSound('undo');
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
  }, [lastUndoBatch, undoBusy, canUseCloudCopy, onNotifyCopy, playSound, t]);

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
        className={`px-3.5 py-3 whitespace-nowrap sticky top-0 z-10 bg-[#F8FAFC] dark:bg-[#1A222C] border-b border-[#E2E6EC] dark:border-[#263140] ${
          alignEnd ? 'text-end' : 'text-start'
        }`}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={`group inline-flex items-center gap-1 text-xs font-semibold tracking-wide transition-colors ${
            isActive
              ? 'text-[#151C24] dark:text-[#F1F5F9]'
              : 'text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-[#F1F5F9]'
          } ${alignEnd ? 'flex-row-reverse' : ''}`}
        >
          <span>{header}</span>
          {isActive ? (
            sort.dir === 'asc' ? (
              <ArrowUp className="w-3.5 h-3.5 text-[#E47911] dark:text-[#FF9900] shrink-0" aria-hidden="true" />
            ) : (
              <ArrowDown className="w-3.5 h-3.5 text-[#E47911] dark:text-[#FF9900] shrink-0" aria-hidden="true" />
            )
          ) : (
            <ArrowUpDown
              className="w-3 h-3 opacity-0 group-hover:opacity-65 shrink-0 transition-opacity"
              aria-hidden="true"
            />
          )}
        </button>
      </th>
    );
  }

  if (!output) {
    return (
      <section className="animate-surface-enter card-surface rounded-[24px] px-6 py-20 sm:py-24 text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-[#E8ECF2] dark:bg-[#1A222C] border border-[#D4DAE3] dark:border-[#263140] flex items-center justify-center mb-4">
          <FileText className="w-6 h-6 text-[#44474B] dark:text-[#B8C1CE]" aria-hidden="true" />
        </div>
        <h2 className="font-heading text-[18px] font-bold text-[#151C24] dark:text-[#F1F5F9] mb-1.5">
          {hasRawFiles
            ? t('Files ready to reconcile', 'الملفات جاهزة للمطابقة')
            : t('No results yet', 'لسه مفيش نتايج')}
        </h2>
        <p className="text-[13px] sm:text-sm text-[#44474B] dark:text-[#B8C1CE] max-w-md mx-auto">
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
    <div className="animate-surface-enter space-y-3">
      {/* Liquid Glass Results Toolbar (separate from solid table card — never glass on glass) */}
      <div className="relative z-20 glass-toolbar rounded-[24px] px-4 sm:px-5 py-3.5 sm:py-4 space-y-3 overflow-visible">
        {/* Row 1: Segmented Output Switch + Summary Pills */}
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div
            className="inline-flex w-full sm:w-auto rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-[#E8ECF2] dark:bg-[#1A222C] p-1 shrink-0"
            role="tablist"
            aria-label={t('Output table', 'الجدول الناتج')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'builder'}
              onClick={() => setActiveTab('builder')}
              className={`spring-press flex-1 sm:flex-initial h-8 px-4 text-[13px] rounded-full whitespace-nowrap ${
                activeTab === 'builder'
                  ? 'bg-white dark:bg-[#131A22] text-[#151C24] dark:text-[#F1F5F9] font-semibold shadow-sm'
                  : 'text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-[#F1F5F9] font-medium'
              }`}
            >
              {t('Pick Details', 'تفاصيل السحب')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'validation'}
              onClick={() => setActiveTab('validation')}
              className={`spring-press flex-1 sm:flex-initial h-8 px-4 text-[13px] rounded-full whitespace-nowrap ${
                activeTab === 'validation'
                  ? 'bg-white dark:bg-[#131A22] text-[#151C24] dark:text-[#F1F5F9] font-semibold shadow-sm'
                  : 'text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-[#F1F5F9] font-medium'
              }`}
            >
              {t('Review Sheet', 'شيت المراجعة')}
            </button>
          </div>

          {/* Inline Status Pills */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[#E8ECF2] dark:bg-[#1A222C] text-[#151C24] dark:text-[#F1F5F9] font-semibold whitespace-nowrap">
              <span className="tabular-nums">{summary.totalUniqueOrders}</span>
              <span>{t('orders', 'طلب')}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-[#E6F4EA] dark:bg-[#0F3D29] text-[#146C2E] dark:text-[#A7F3D0] font-semibold whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{summary.matchedOutbound}</span>
              <span>{t('matched', 'مطابق')}</span>
            </span>

            {summary.missingOutbound > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChangeMissingOnly(!missingOnly);
                  if (!missingOnly) setMismatchOnly(false);
                }}
                aria-pressed={missingOnly}
                className={`spring-press inline-flex items-center gap-1.5 h-7 px-3 rounded-full font-semibold whitespace-nowrap border ${
                  missingOnly
                    ? 'bg-[#BA1A1A] text-white border-[#BA1A1A] dark:bg-[#FECACA] dark:text-[#5C1414] dark:border-[#FECACA]'
                    : 'bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA] border-transparent hover:border-[#BA1A1A]/40 dark:hover:border-[#FECACA]/40'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">{summary.missingOutbound}</span>
                <span>{t('missing', 'ناقص')}</span>
              </button>
            )}

            {asinMismatchCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMismatchOnly((v) => !v);
                  if (!mismatchOnly) onChangeMissingOnly(false);
                }}
                aria-pressed={mismatchOnly}
                title={t(
                  'Matched Order ID only — ASIN differs from Outbound',
                  'تطابق بالـ Order ID بس — الـ ASIN مختلف عن Outbound',
                )}
                className={`spring-press inline-flex items-center gap-1.5 h-7 px-3 rounded-full font-semibold whitespace-nowrap border ${
                  mismatchOnly
                    ? 'bg-[#9A4E00] text-white border-[#9A4E00] dark:bg-[#FDE68A] dark:text-[#4A2800] dark:border-[#FDE68A]'
                    : 'bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FDE68A] border-[#F5B567]/60 dark:border-[#B45309] hover:border-[#FF9900]'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">{asinMismatchCount}</span>
                <span>{t('ASIN mismatch', 'ASIN مختلف')}</span>
              </button>
            )}

            {summary.dedupedOrders > 0 && (
              <span className="inline-flex items-center h-7 px-3 rounded-full bg-white/80 dark:bg-[#1A222C] border border-[#C5C6CB]/70 dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] font-medium tabular-nums whitespace-nowrap">
                {summary.dedupedOrders} {t('deduped', 'مكرر اتشال')}
              </span>
            )}
          </div>
        </div>

        {/* Row 2: Picker Filter + Search + Copy + Undo + Export */}
        <div className="flex flex-wrap items-center gap-2">
          {uniquePickers.length > 1 && (
            <GlassSelect
              value={pickerFilter}
              options={[
                { value: 'ALL', label: t('All pickers', 'كل الـ Pickers') },
                ...uniquePickers.map((p) => ({ value: p, label: p, dir: 'ltr' as const })),
              ]}
              onChange={setPickerFilter}
              ariaLabel={t('Filter by picker', 'تصفية بالـ Picker')}
              active={pickerFilter !== 'ALL'}
              mono={pickerFilter !== 'ALL'}
              triggerClassName="flex-1 sm:flex-initial min-w-[155px]"
              optionDir="ltr"
            />
          )}

          <div className="relative flex-1 sm:flex-initial min-w-[180px] sm:w-56">
            <Search
              className="w-4 h-4 text-[#44474B] dark:text-[#B8C1CE] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search Order ID, ASIN...', 'بحث في Order ID أو ASIN...')}
              className="w-full h-9 ps-9 pe-8 text-[13px] bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:border-[#8D95A0] dark:hover:border-[#4B586B] rounded-full text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/75 dark:placeholder:text-[#B8C1CE]/70 focus:outline-none focus:border-[#FF9900] transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('Clear search', 'مسح البحث')}
                className="spring-press absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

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
            className={`spring-press flex-1 sm:flex-initial h-9 px-5 rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm disabled:opacity-50 ${
              copiedCount !== null
                ? 'bg-[#146C2E] text-white'
                : 'bg-[#FF9900] hover:bg-[#E47911] text-[#131A22]'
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

          {canUndoHere && (
            <button
              type="button"
              disabled={undoBusy}
              onClick={() => void handleUndoCopy()}
              title={t('Undo your last copy', 'تراجع عن آخر نسخ عملته')}
              className="spring-press h-9 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#FFDAD6]/60 dark:hover:bg-[#5C1414]/60 hover:border-[#BA1A1A]/40 text-[#151C24] dark:text-[#F1F5F9] hover:text-[#BA1A1A] dark:hover:text-[#FECACA] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Undo copy', 'تراجع')}</span>
            </button>
          )}

          <div className="relative" ref={exportRef}>
            <button
              type="button"
              disabled={activeCount === 0}
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              className="spring-press h-9 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Export', 'تصدير')}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#44474B] dark:text-[#B8C1CE]" aria-hidden="true" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                className="animate-surface-enter glass-menu absolute end-0 mt-2 w-52 rounded-2xl p-1.5 z-50 text-[13px]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    downloadTabCsv(activeTab, branch, filteredValidation, filteredBuilder);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start rounded-xl hover:bg-[#131A22]/8 dark:hover:bg-white/12 text-[#151C24] dark:text-[#F1F5F9] transition-colors"
                >
                  {t('CSV (current tab)', 'CSV (الجدول ده)')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    downloadTabXlsx(activeTab, branch, filteredValidation, filteredBuilder);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start rounded-xl hover:bg-[#131A22]/8 dark:hover:bg-white/12 text-[#151C24] dark:text-[#F1F5F9] transition-colors"
                >
                  {t('Excel (current tab)', 'Excel (الجدول ده)')}
                </button>
                <div className="my-1 border-t border-black/10 dark:border-white/12" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    downloadCombinedWorkbook(output, branch);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start rounded-xl hover:bg-[#131A22]/8 dark:hover:bg-white/12 text-[#151C24] dark:text-[#F1F5F9] font-semibold transition-colors"
                >
                  {t('Both Sheets (.xlsx)', 'الشيتين مع بعض (.xlsx)')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Solid Results Table Card */}
      <section className="card-surface rounded-[24px] overflow-hidden">
        {/* Offline, Error, or Conflict Copy Guard Notice */}
        {(copyOffline || copyConflictWarning || copyLogError) && (
          <div
            className={`px-4 sm:px-5 py-2.5 border-b text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
              copyConflictWarning || copyLogError
                ? 'bg-[#FFDAD6] dark:bg-[#5C1414] border-[#BA1A1A]/25 dark:border-[#FECACA]/20 text-[#7F1111] dark:text-[#FECACA]'
                : 'bg-[#FFEEE0] dark:bg-[#4A2800] border-[#F5B567] dark:border-[#B45309] text-[#7A3E00] dark:text-[#FDE68A]'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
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
            </div>
            {copyConflictWarning && (
              <button
                type="button"
                onClick={() => setCopyConflictWarning(null)}
                aria-label={t('Dismiss', 'اقفل')}
                className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Horizontally Scrollable Solid Table with Sticky Header */}
        <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-300px)] min-h-[260px]">
          {activeTab === 'builder' ? (
            <table className="w-full text-[13px] border-collapse min-w-[880px]">
              <thead>
                <tr>{READY_BUILDER_HEADERS.map(renderSortHeader)}</tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#263140]">
                {pageBuilder.map((row) => {
                  const orderCellKey = `b-o-${row.orderId}-${row.asin}`;
                  const asinCellKey = `b-a-${row.orderId}-${row.asin}`;
                  return (
                    <tr
                      key={`${row.orderId}-${row.asin}`}
                      className={`transition-colors ${
                        !row.matched
                          ? 'bg-[var(--row-err-bg)] hover:bg-[var(--row-err-hover)]'
                          : row.asinMismatch
                            ? 'bg-[var(--row-warn-bg)] hover:bg-[var(--row-warn-hover)]'
                            : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C]'
                      }`}
                    >
                      <td
                        className="px-3.5 py-3 whitespace-nowrap font-mono text-xs tabular-nums text-[#151C24] dark:text-[#F1F5F9]"
                        dir="ltr"
                      >
                        {formatDisplayDate(row.shipIso) || row.date}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        <button
                          type="button"
                          onClick={() => void handleCopySingleCell(orderCellKey, row.orderId)}
                          title={t('Click to copy Order ID', 'دوس عشان تنسخ Order ID')}
                          className="inline-flex items-center gap-1 hover:text-[#E47911] dark:hover:text-[#FF9900] transition-colors"
                        >
                          <span>{row.orderId}</span>
                          {copiedCellKey === orderCellKey && (
                            <Check className="w-3.5 h-3.5 text-[#146C2E] dark:text-[#A7F3D0]" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        <button
                          type="button"
                          onClick={() => void handleCopySingleCell(asinCellKey, row.asin)}
                          title={t('Click to copy ASIN', 'دوس عشان تنسخ ASIN')}
                          className="inline-flex items-center gap-1 hover:text-[#E47911] dark:hover:text-[#FF9900] transition-colors"
                        >
                          <span>{row.asin}</span>
                          {copiedCellKey === asinCellKey && (
                            <Check className="w-3.5 h-3.5 text-[#146C2E] dark:text-[#A7F3D0]" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 max-w-[280px] truncate text-[#151C24] dark:text-[#F1F5F9]" title={row.product}>
                        {row.product}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.matched ? (
                          row.picker || '—'
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA] text-[11px] font-sans font-semibold">
                            {t('Missing pick', 'سحب مفقود')}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs tabular-nums text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.matched ? (
                          extractOutboundDateOnly(row.outbound)
                        ) : (
                          <span className="text-[#44474B] dark:text-[#B8C1CE]">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs tabular-nums text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.pickTimestamp || '—'}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.pickLocation || '—'}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap text-end font-mono text-xs font-medium tabular-nums text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.quantity || '—'}
                      </td>
                    </tr>
                  );
                })}
                {pageBuilder.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-14 text-center text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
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
                          className="text-[#E47911] dark:text-[#FF9900] hover:underline font-semibold ms-1"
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
            <table className="w-full text-[13px] border-collapse min-w-[760px]">
              <thead>
                <tr>{READY_VALIDATION_HEADERS.map(renderSortHeader)}</tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#263140]">
                {pageValidation.map((row) => {
                  const orderCellKey = `v-o-${row.orderId}-${row.asin}`;
                  const asinCellKey = `v-a-${row.orderId}-${row.asin}`;
                  return (
                    <tr
                      key={`${row.orderId}-${row.asin}`}
                      className={`transition-colors ${
                        !row.matched
                          ? 'bg-[var(--row-err-bg)] hover:bg-[var(--row-err-hover)]'
                          : row.asinMismatch
                            ? 'bg-[var(--row-warn-bg)] hover:bg-[var(--row-warn-hover)]'
                            : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C]'
                      }`}
                    >
                      <td
                        className="px-3.5 py-3 whitespace-nowrap font-mono text-xs tabular-nums text-[#151C24] dark:text-[#F1F5F9]"
                        dir="ltr"
                      >
                        {formatDisplayDate(row.shipIso) || row.date}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        <button
                          type="button"
                          onClick={() => void handleCopySingleCell(orderCellKey, row.orderId)}
                          title={t('Click to copy Order ID', 'دوس عشان تنسخ Order ID')}
                          className="inline-flex items-center gap-1 hover:text-[#E47911] dark:hover:text-[#FF9900] transition-colors"
                        >
                          <span>{row.orderId}</span>
                          {copiedCellKey === orderCellKey && (
                            <Check className="w-3.5 h-3.5 text-[#146C2E] dark:text-[#A7F3D0]" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        <button
                          type="button"
                          onClick={() => void handleCopySingleCell(asinCellKey, row.asin)}
                          title={t('Click to copy ASIN', 'دوس عشان تنسخ ASIN')}
                          className="inline-flex items-center gap-1 hover:text-[#E47911] dark:hover:text-[#FF9900] transition-colors"
                        >
                          <span>{row.asin}</span>
                          {copiedCellKey === asinCellKey && (
                            <Check className="w-3.5 h-3.5 text-[#146C2E] dark:text-[#A7F3D0]" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 max-w-[300px] truncate text-[#151C24] dark:text-[#F1F5F9]" title={row.product}>
                        {row.product}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.concessionReason}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                        {row.matched ? (
                          row.picker || '—'
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA] text-[11px] font-sans font-semibold">
                            {t('Missing pick', 'سحب مفقود')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {pageValidation.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-14 text-center text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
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
                          className="text-[#E47911] dark:text-[#FF9900] hover:underline font-semibold ms-1"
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
          <div className="px-4 sm:px-5 py-3 border-t border-[#E2E6EC] dark:border-[#263140] bg-[#F8FAFC] dark:bg-[#1A222C] flex items-center justify-between text-xs text-[#44474B] dark:text-[#B8C1CE]">
            <span className="font-mono tabular-nums">
              {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, activeCount)} / {activeCount}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label={t('Previous page', 'الصفحة السابقة')}
                className="spring-press h-8 w-8 rounded-full bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] inline-flex items-center justify-center hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
              </button>
              <span className="px-2 font-mono font-semibold tabular-nums text-[#151C24] dark:text-[#F1F5F9]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label={t('Next page', 'الصفحة التالية')}
                className="spring-press h-8 w-8 rounded-full bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] inline-flex items-center justify-center hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>
          </div>
        )}
      </section>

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
    </div>
  );
}
