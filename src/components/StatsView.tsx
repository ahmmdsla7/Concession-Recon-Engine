import {
  ArrowLeft,
  BarChart3,
  Calendar,
  Check,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  History,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveCoreReasons, resolveCoreReasonSet } from '../constants';
import { useI18n } from '../i18n';
import type { AccessStatus } from '../lib/access';
import { formatDisplayDate } from '../lib/dateUtils';
import { copyTextToClipboard } from '../lib/exporter';
import {
  computeBranchStats,
  detectDateConflicts,
  downloadBranchStatsCsv,
  extractAvailableMonths,
  type StatsRange,
  type StatsReasonScope,
} from '../lib/stats';
import type { BranchStatsStore, ReconOutput, StatsLedgerEntry } from '../types';
import { GlassSelect, type GlassSelectOption } from './GlassSelect';

export interface CloudAuthInfo {
  uid: string;
  label: string;
}

export interface PendingDeviceUploadsInfo {
  entryCount: number;
  deviceCount: number;
  chunkCount: number;
  busy: boolean;
  onMergeToCloud: () => void;
  onDiscard: () => void;
}

interface StatsViewProps {
  branch: string;
  statsStore: BranchStatsStore;
  latestOutput: ReconOutput | null;
  coreReasons?: string[];
  cloudUser: CloudAuthInfo | null;
  accessStatus: AccessStatus;
  canAccessBranch: boolean;
  isAdmin?: boolean;
  cloudSyncing: boolean;
  pendingDeviceUploads?: PendingDeviceUploadsInfo | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onImportHistoryFile: (file: File) => void;
  onUndoBatch: (batchId: string) => void;
  onBack: () => void;
  onRequestClearStats: () => void;
}

type DrilldownFilter =
  | { kind: 'picker'; value: string; label: string }
  | { kind: 'product'; value: string; label: string; sub?: string }
  | { kind: 'reason'; value: string; label: string };

export function StatsView({
  branch,
  statsStore,
  latestOutput,
  coreReasons,
  cloudUser,
  accessStatus,
  canAccessBranch,
  isAdmin = false,
  cloudSyncing,
  pendingDeviceUploads = null,
  onSignIn,
  onSignOut,
  onSyncNow,
  onImportHistoryFile,
  onUndoBatch,
  onBack,
  onRequestClearStats,
}: StatsViewProps) {
  const { lang, t } = useI18n();
  const [range, setRange] = useState<StatsRange>('all');
  const [reasonScope, setReasonScope] = useState<StatsReasonScope>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [drilldown, setDrilldown] = useState<DrilldownFilter | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showAllPickers, setShowAllPickers] = useState(false);
  const trendScrollRef = useRef<HTMLDivElement>(null);
  const importCsvRef = useRef<HTMLInputElement>(null);

  const availableMonths = useMemo(
    () => extractAvailableMonths(statsStore.entries, lang),
    [statsStore.entries, lang],
  );

  const monthOptions: GlassSelectOption[] = useMemo(
    () => [
      { value: '', label: t('Select month...', 'اختر شهراً...') },
      ...availableMonths.map((m) => ({
        value: m.key,
        label: m.label,
        hint: `(${m.count})`,
      })),
    ],
    [availableMonths, t],
  );

  const hasAnyRealReasonsInStore = useMemo(
    () => statsStore.entries.some((e) => e.concessionReason.trim() !== ''),
    [statsStore.entries],
  );

  const dateConflicts = useMemo(
    () => detectDateConflicts(statsStore.entries),
    [statsStore.entries],
  );

  const uploadLogs = useMemo(
    () => statsStore.uploadLogs ?? [],
    [statsStore.uploadLogs],
  );

  // Reset selected month if it no longer exists (e.g. after switching branches or clearing stats)
  useEffect(() => {
    if (selectedMonth && !availableMonths.some((m) => m.key === selectedMonth)) {
      setSelectedMonth('');
      setRange('all');
    }
    setDrilldown(null);
    setShowAllPickers(false);
  }, [branch, availableMonths, selectedMonth]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDrilldown(null);
        setHistoryOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeCoreList = useMemo(() => resolveCoreReasons(coreReasons), [coreReasons]);
  const activeCoreSet = useMemo(() => resolveCoreReasonSet(coreReasons), [coreReasons]);

  const summary = useMemo(
    () =>
      computeBranchStats(
        statsStore.entries,
        range,
        latestOutput,
        selectedMonth || null,
        hasAnyRealReasonsInStore ? reasonScope : 'all',
        activeCoreSet,
      ),
    [
      statsStore.entries,
      range,
      latestOutput,
      selectedMonth,
      reasonScope,
      hasAnyRealReasonsInStore,
      activeCoreSet,
    ],
  );

  const drilldownRows = useMemo((): StatsLedgerEntry[] => {
    if (!drilldown) return [];
    const target = drilldown.value.trim().toLowerCase();
    return summary.scopedEntries
      .filter((e) => {
        if (drilldown.kind === 'picker') return e.picker.trim().toLowerCase() === target;
        if (drilldown.kind === 'product') return e.asin.trim().toLowerCase() === target;
        return (e.concessionReason.trim() || 'Unspecified').toLowerCase() === target;
      })
      .sort((a, b) => b.shipIso.localeCompare(a.shipIso) || a.orderId.localeCompare(b.orderId));
  }, [drilldown, summary.scopedEntries]);

  const activePeriodLabel = useMemo(() => {
    if (range === 'month' && selectedMonth) return selectedMonth;
    return range.toUpperCase();
  }, [range, selectedMonth]);

  const activePeriodDisplay = useMemo(() => {
    if (range === 'month' && selectedMonth) {
      return availableMonths.find((m) => m.key === selectedMonth)?.label ?? selectedMonth;
    }
    if (range === '7d') return t('Last 7 days', 'آخر 7 أيام');
    if (range === '30d') return t('Last 30 days', 'آخر 30 يوم');
    return t('All time', 'كل الفترات');
  }, [availableMonths, range, selectedMonth, t]);

  const maxDaily = useMemo(
    () => Math.max(1, ...summary.dailyTrend.map((d) => d.count)),
    [summary.dailyTrend],
  );
  const isDenseTrend = summary.dailyTrend.length > 31;
  const visiblePickers = useMemo(
    () => (showAllPickers ? summary.topPickers : summary.topPickers.slice(0, 15)),
    [summary.topPickers, showAllPickers],
  );
  const hasRealReasons = useMemo(
    () => summary.topReasons.some((r) => r.reason !== 'Unspecified'),
    [summary.topReasons],
  );
  const maxPicker = summary.topPickers[0]?.count ?? 1;
  const maxProduct = summary.topProducts[0]?.count ?? 1;
  const maxReason = summary.topReasons[0]?.count ?? 1;

  // Keep most recent dates visible when a dense multi-month trend overflows horizontally
  useEffect(() => {
    const el = trendScrollRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth;
    } else {
      el.scrollLeft = 0;
    }
  }, [branch, range, selectedMonth, summary.dailyTrend.length]);

  const quickRanges: { id: Exclude<StatsRange, 'month'>; label: string }[] = [
    { id: 'all', label: t('All time', 'الكل') },
    { id: '30d', label: t('30 days', '30 يوم') },
    { id: '7d', label: t('7 days', '7 أيام') },
  ];

  async function handleCopyId(val: string) {
    if (!val) return;
    const ok = await copyTextToClipboard(val);
    if (ok) {
      setCopiedId(val);
      setTimeout(() => setCopiedId((cur) => (cur === val ? null : cur)), 1100);
    }
  }

  return (
    <div className="animate-surface-enter space-y-4">
      {/* Liquid Glass Header Control Bar (overflow-visible so GlassSelect popover isn't clipped) */}
      <div className="relative z-20 glass-toolbar rounded-[24px] overflow-visible">
        <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="spring-press h-9 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
              <span>{t('Back', 'رجوع')}</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h2 className="font-heading text-[18px] sm:text-[20px] font-bold text-[#151C24] dark:text-[#F1F5F9] tracking-tight">
                  {t('Branch Stats', 'إحصائيات الفرع')}
                </h2>
                <span className="font-mono text-sm font-semibold text-[#44474B] dark:text-[#B8C1CE]" dir="ltr">
                  {branch}
                </span>
                <span className="text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
                  · {activePeriodDisplay}
                </span>
              </div>
              {summary.hasSampleOnly && (
                <p className="text-xs font-medium text-[#7A3E00] dark:text-[#FDE68A] mt-0.5">
                  {t(
                    'Sample preview only — uploading real Concession files replaces this automatically.',
                    'دي بيانات تجربة بس — أول ما ترفع ملفات Concession حقيقية هتتبدل لوحدها.',
                  )}
                </p>
              )}
            </div>
          </div>

          {/* Right Filters: Quick Ranges + Custom Glass Month Selector + Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              className="inline-flex rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-[#E8ECF2] dark:bg-[#1A222C] p-1"
              role="tablist"
              aria-label={t('Date range', 'النطاق الزمني')}
            >
              {quickRanges.map((opt) => {
                const active = range === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setRange(opt.id);
                      setSelectedMonth('');
                    }}
                    className={`spring-press h-7 px-3.5 text-xs rounded-full whitespace-nowrap ${
                      active
                        ? 'bg-[#FF9900] text-[#131A22] font-semibold shadow-xs'
                        : 'text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-[#F1F5F9] font-medium'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {availableMonths.length > 0 && (
              <GlassSelect
                value={range === 'month' ? selectedMonth : ''}
                options={monthOptions}
                onChange={(val) => {
                  if (!val) {
                    setSelectedMonth('');
                    setRange('all');
                  } else {
                    setSelectedMonth(val);
                    setRange('month');
                  }
                }}
                ariaLabel={t('Filter by month', 'اختر شهراً')}
                placeholder={t('Select month...', 'اختر شهراً...')}
                icon={<Calendar className="w-3.5 h-3.5" aria-hidden="true" />}
                active={range === 'month'}
                align="end"
                triggerClassName="min-w-[165px]"
              />
            )}

            <button
              type="button"
              disabled={summary.totalLines === 0}
              onClick={() => downloadBranchStatsCsv(branch, activePeriodLabel, summary)}
              className="spring-press h-9 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 shadow-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Export', 'تصدير')}</span>
            </button>

            {statsStore.entries.length > 0 && (
              <button
                type="button"
                onClick={onRequestClearStats}
                aria-label={t('Clear stats', 'مسح الإحصائيات')}
                title={t('Clear stats', 'مسح الإحصائيات')}
                className="spring-press h-9 w-9 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#FFDAD6] dark:hover:bg-[#5C1414] hover:border-[#BA1A1A]/35 text-[#44474B] dark:text-[#B8C1CE] hover:text-[#BA1A1A] dark:hover:text-[#FECACA] inline-flex items-center justify-center shadow-xs"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Secondary Tools Strip: Cloud Sync + Reason Scope + History + Import CSV */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {cloudUser ? (
              <>
                {canAccessBranch ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-[#E6F4EA] dark:bg-[#0F3D29] text-[#146C2E] dark:text-[#A7F3D0] font-semibold">
                      <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {isAdmin
                          ? t('Admin · All branches + devices', 'أدمن · كل الفروع + الأجهزة')
                          : t('Assigned · Local + Cloud', 'فرع مسموح · محلي + السحابة')}
                      </span>
                    </span>
                    <span className="text-[#44474B] dark:text-[#B8C1CE] font-medium hidden sm:inline">
                      · {cloudUser.label}
                    </span>
                    <button
                      type="button"
                      disabled={cloudSyncing}
                      onClick={onSyncNow}
                      className="spring-press h-7 px-3 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${cloudSyncing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{cloudSyncing ? t('Syncing...', 'بيزامن...') : t('Sync', 'مزامنة')}</span>
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA] font-semibold">
                    <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {accessStatus === 'no_access'
                        ? t('No cloud access — local mode only', 'مفيش صلاحية للسحابة — شغال محلي بس')
                        : accessStatus === 'unverified'
                          ? t('Email not verified — local mode only', 'الإيميل مش متوثّق — شغال محلي بس')
                          : t(`No access to branch ${branch} — local mode only`, `مفيش صلاحية لفرع ${branch} — شغال محلي بس`)}
                    </span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  title={t('Sign out', 'تسجيل الخروج')}
                  className="spring-press h-7 px-3 rounded-full bg-white/75 dark:bg-[#1A222C] border border-[#C5C6CB]/80 dark:border-[#364152] hover:bg-white dark:hover:bg-[#242F3D] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-[#F1F5F9] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <LogOut className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('Sign out', 'خروج')}</span>
                </button>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-[#E8ECF2] dark:bg-[#1A222C] text-[#44474B] dark:text-[#B8C1CE] font-medium">
                  <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('Saved locally on this browser', 'متحفظ على المتصفح ده بس')}</span>
                </span>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="spring-press h-7 px-3.5 rounded-full bg-[#131A22] hover:bg-[#1F2A37] dark:bg-[#F1F5F9] dark:hover:bg-white text-white dark:text-[#131A22] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
                >
                  <Cloud className="w-3 h-3 text-[#FF9900]" aria-hidden="true" />
                  <span>{t('Sign in to sync', 'سجل دخول عشان تزامن')}</span>
                </button>
              </>
            )}

            {dateConflicts > 0 && (
              <span
                className="inline-flex items-center h-7 px-2.5 rounded-full bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#F5B567]/60 dark:border-[#B45309] text-[11px] font-semibold text-[#7A3E00] dark:text-[#FDE68A] tabular-nums"
                title={t(
                  'Same Order ID + ASIN appeared with two different ship dates across uploads',
                  'نفس الـ Order ID والـ ASIN ظهروا بتاريخين مختلفين بين الملفات — اتحفظ أقدم تاريخ',
                )}
              >
                {dateConflicts} {t('date-shift pair(s)', 'طلب بتاريخ مختلف')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasAnyRealReasonsInStore && (
              <div className="inline-flex rounded-full border border-[#C5C6CB] dark:border-[#364152] bg-[#E8ECF2] dark:bg-[#1A222C] p-0.5">
                <button
                  type="button"
                  onClick={() => setReasonScope('all')}
                  className={`spring-press h-6 px-2.5 text-[11px] rounded-full whitespace-nowrap ${
                    reasonScope === 'all'
                      ? 'bg-[#131A22] dark:bg-[#F1F5F9] text-white dark:text-[#131A22] font-semibold'
                      : 'text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white font-medium'
                  }`}
                >
                  {t('All reasons', 'كل الأسباب')}
                </button>
                <button
                  type="button"
                  onClick={() => setReasonScope('core')}
                  className={`spring-press h-6 px-2.5 text-[11px] rounded-full whitespace-nowrap ${
                    reasonScope === 'core'
                      ? 'bg-[#131A22] dark:bg-[#F1F5F9] text-white dark:text-[#131A22] font-semibold'
                      : 'text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white font-medium'
                  }`}
                >
                  {t(`Core ${activeCoreList.length}`, `الأساسية ${activeCoreList.length}`)}
                </button>
              </div>
            )}

            <input
              ref={importCsvRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onImportHistoryFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => importCsvRef.current?.click()}
              className="spring-press h-7 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3 h-3" aria-hidden="true" />
              <span>{t('Import CSV', 'استيراد CSV')}</span>
            </button>

            {uploadLogs.length > 0 && (
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="spring-press h-7 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums"
              >
                <History className="w-3 h-3" aria-hidden="true" />
                <span>
                  {t('History', 'السجل')} ({uploadLogs.length})
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Admin-only banner when unsigned-in/unassigned devices uploaded rows for this branch */}
      {isAdmin && pendingDeviceUploads && pendingDeviceUploads.entryCount > 0 && (
        <div className="animate-surface-enter px-4 sm:px-5 py-3 rounded-2xl bg-[#FFEEE0] dark:bg-[#3B2306] border border-[#F5B567] dark:border-[#B45309] text-xs sm:text-[13px] text-[#7A3E00] dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
          <div className="flex items-center gap-2 min-w-0">
            <MonitorSmartphone className="w-4 h-4 shrink-0 text-[#C7511F] dark:text-[#FFBD59]" aria-hidden="true" />
            <span className="font-medium leading-snug">
              {t(
                `Includes ${pendingDeviceUploads.entryCount.toLocaleString()} row(s) uploaded from ${pendingDeviceUploads.deviceCount} unsigned-in / unassigned device(s). Save to share with assigned members or discard.`,
                `المعروض يشمل ${pendingDeviceUploads.entryCount.toLocaleString()} سطر مرفوع من ${pendingDeviceUploads.deviceCount} جهاز غير مسجل أو غير مضاف للفرع. احفظهم للسحابة لمشاركتهم أو احذفهم.`,
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={pendingDeviceUploads.busy}
              onClick={pendingDeviceUploads.onMergeToCloud}
              className="spring-press h-8 px-3.5 rounded-full bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {pendingDeviceUploads.busy
                  ? t('Saving...', 'بيحفظ...')
                  : t('Save to cloud', 'حفظ في السحابة')}
              </span>
            </button>
            <button
              type="button"
              disabled={pendingDeviceUploads.busy}
              onClick={pendingDeviceUploads.onDiscard}
              className="spring-press h-8 px-3 rounded-full bg-white/85 dark:bg-black/30 border border-[#C7511F]/35 dark:border-[#FDE68A]/35 hover:bg-white dark:hover:bg-black/50 text-[#7A3E00] dark:text-[#FDE68A] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>{t('Discard', 'حذف')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {statsStore.entries.length === 0 ? (
        <section className="card-surface rounded-[24px] px-6 py-16 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#E8ECF2] dark:bg-[#1A222C] border border-[#D4DAE3] dark:border-[#263140] flex items-center justify-center mb-4">
            <BarChart3 className="w-6 h-6 text-[#44474B] dark:text-[#B8C1CE]" aria-hidden="true" />
          </div>
          <h3 className="font-heading text-[18px] font-bold text-[#151C24] dark:text-[#F1F5F9] mb-1.5">
            {t(`No stats recorded for ${branch} yet`, `لسه مفيش إحصائيات متسجلة لفرع ${branch}`)}
          </h3>
          <p className="text-[13px] sm:text-sm text-[#44474B] dark:text-[#B8C1CE] max-w-md mx-auto">
            {t(
              'Every Concession file you upload (daily, weekly, or full month) is automatically added here without duplicates.',
              'أي ملف Concession هترفعه (يومي أو أسبوعي أو شهر كامل) بيتحفظ هنا لوحده من غير أي تكرار.',
            )}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => importCsvRef.current?.click()}
              className="spring-press h-9 px-5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-semibold inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Import history CSV', 'استيراد أرشيف CSV')}</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* KPI Strip — Solid Cards matching Mockup 5 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="card-surface rounded-[24px] p-5 hover:border-[#9AA3AE] dark:hover:border-[#4B586B] transition-colors">
              <div className="text-xs font-medium text-[#44474B] dark:text-[#B8C1CE] mb-2">
                {t('Concession lines', 'إجمالي سطور الـ Concession')}
              </div>
              <div className="font-heading text-[30px] sm:text-[32px] leading-none font-bold text-[#151C24] dark:text-[#F1F5F9] tabular-nums tracking-tight">
                {summary.totalLines.toLocaleString()}
              </div>
              <div className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-2.5 tabular-nums">
                {summary.uniqueOrders.toLocaleString()} {t('orders', 'طلب')} ·{' '}
                {summary.linesPerOrder} {t('/ order', '/ طلب')}
              </div>
            </div>

            <div className="card-surface rounded-[24px] p-5 hover:border-[#9AA3AE] dark:hover:border-[#4B586B] transition-colors">
              <div className="text-xs font-medium text-[#44474B] dark:text-[#B8C1CE] mb-2">
                {t('Affected pickers', 'الـ Pickers المتأثرين')}
              </div>
              <div className="font-heading text-[30px] sm:text-[32px] leading-none font-bold text-[#151C24] dark:text-[#F1F5F9] tabular-nums tracking-tight">
                {summary.uniquePickers.toLocaleString()}
              </div>
              <div className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-2.5 truncate tabular-nums">
                {summary.topPickers[0] ? (
                  <>
                    {t('Top:', 'الأعلى:')}{' '}
                    <span className="font-mono font-semibold text-[#151C24] dark:text-[#F1F5F9]" dir="ltr">
                      {summary.topPickers[0].picker}
                    </span>{' '}
                    ({summary.topPickers[0].count})
                  </>
                ) : (
                  '—'
                )}
              </div>
            </div>

            <div className="card-surface rounded-[24px] p-5 hover:border-[#9AA3AE] dark:hover:border-[#4B586B] transition-colors">
              <div className="text-xs font-medium text-[#44474B] dark:text-[#B8C1CE] mb-2">
                {t('Affected products', 'المنتجات المتأثرة')}
              </div>
              <div className="font-heading text-[30px] sm:text-[32px] leading-none font-bold text-[#151C24] dark:text-[#F1F5F9] tabular-nums tracking-tight">
                {summary.uniqueProducts.toLocaleString()}
              </div>
              <div className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-2.5 tabular-nums">
                {summary.repeatAsinCount} {t('repeat ASINs (2+)', 'منتجات متكررة (2+)')}
              </div>
            </div>

            <div className="card-surface rounded-[24px] p-5 hover:border-[#9AA3AE] dark:hover:border-[#4B586B] transition-colors">
              <div className="text-xs font-medium text-[#44474B] dark:text-[#B8C1CE] mb-2">
                {t('Days tracked', 'الأيام المتسجلة')}
              </div>
              <div className="font-heading text-[30px] sm:text-[32px] leading-none font-bold text-[#151C24] dark:text-[#F1F5F9] tabular-nums tracking-tight">
                {summary.daysCovered.toLocaleString()}
              </div>
              <div className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-2.5 truncate tabular-nums">
                {summary.peakDay
                  ? `${t('Peak:', 'الذروة:')} ${summary.peakDay.display} (${summary.peakDay.count})`
                  : '—'}
              </div>
            </div>
          </div>

          {/* Daily Trend Chart — Solid Card */}
          {summary.dailyTrend.length > 0 && (
            <section className="card-surface rounded-[24px] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
                <div>
                  <h3 className="font-heading text-[16px] font-bold text-[#151C24] dark:text-[#F1F5F9]">
                    {t('Daily trend', 'التوزيع اليومي')}
                  </h3>
                  <p className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-0.5">
                    {t(
                      'All unique Concession lines tracked from your uploads — duplicates skipped automatically.',
                      'كل سطور الـ Concession الفريدة من الملفات اللي رفعتها — المكرر بيتشال لوحده.',
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
                  {statsStore.duplicatesSkipped > 0 && (
                    <span className="text-[#44474B] dark:text-[#B8C1CE] font-medium">
                      {statsStore.duplicatesSkipped.toLocaleString()}{' '}
                      {t('duplicates skipped', 'مكرر اتشال')}
                    </span>
                  )}
                  {summary.matchRatePct !== null && (
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#E6F4EA] dark:bg-[#0F3D29] text-[#146C2E] dark:text-[#A7F3D0] font-semibold">
                      {t('Match rate:', 'نسبة المطابقة:')} {summary.matchRatePct}%
                    </span>
                  )}
                </div>
              </div>

              <div ref={trendScrollRef} className="overflow-x-auto pb-2">
                <div className="relative pt-6 pb-6 min-w-full w-max">
                  {/* Subtle horizontal grid lines */}
                  <div className="absolute inset-x-0 top-6 bottom-6 pointer-events-none flex flex-col justify-between">
                    <div className="border-t border-dashed border-[#E2E6EC] dark:border-[#263140]" />
                    <div className="border-t border-dashed border-[#E2E6EC] dark:border-[#263140]" />
                    <div className="border-t border-dashed border-[#E2E6EC] dark:border-[#263140]" />
                    <div className="border-t border-[#C5C6CB] dark:border-[#364152]" />
                  </div>

                  <div
                    className={`relative flex items-end h-40 px-1 ${
                      isDenseTrend ? 'gap-[4px]' : 'gap-3'
                    }`}
                  >
                    {summary.dailyTrend.map((day, idx) => {
                      const heightPct = Math.max(4, Math.round((day.count / maxDaily) * 100));
                      const isPeak =
                        summary.peakDay?.iso === day.iso && summary.dailyTrend.length > 1;
                      const share =
                        summary.totalLines > 0
                          ? Math.round((day.count / summary.totalLines) * 1000) / 10
                          : 0;
                      const prevYm = idx > 0 ? summary.dailyTrend[idx - 1].iso.slice(0, 7) : '';
                      const ym = day.iso.slice(0, 7);
                      const isMonthStart = idx === 0 || ym !== prevYm;
                      const shortMonth = day.display.slice(3, 6);

                      if (isDenseTrend) {
                        return (
                          <div
                            key={day.iso}
                            className={`flex flex-col items-center justify-end w-2.5 h-full group relative shrink-0 ${
                              isMonthStart && idx > 0 ? 'ms-2.5' : ''
                            }`}
                            title={`${day.display} — ${day.count} (${share}%)`}
                          >
                            {isMonthStart && idx > 0 && (
                              <div
                                className="absolute -start-1.5 top-0 bottom-0 border-s border-dashed border-[#C5C6CB] dark:border-[#364152] pointer-events-none"
                                aria-hidden="true"
                              />
                            )}
                            {isPeak && (
                              <span className="text-[11px] font-bold text-[#B85200] dark:text-[#FFBD59] tabular-nums mb-0.5 absolute -top-5 whitespace-nowrap">
                                {day.count}
                              </span>
                            )}
                            <div className="w-full flex-1 flex items-end justify-center">
                              <div
                                className={`w-2 rounded-t-[4px] transition-colors ${
                                  isPeak
                                    ? 'bg-[#E47911] group-hover:bg-[#C7511F]'
                                    : 'bg-[#FF9900] group-hover:bg-[#E47911]'
                                }`}
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            {isMonthStart && (
                              <span
                                className="absolute -bottom-5 start-0 text-[11px] font-medium text-[#44474B] dark:text-[#B8C1CE] whitespace-nowrap"
                                dir="ltr"
                              >
                                {shortMonth}
                              </span>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={day.iso}
                          className="flex flex-col items-center justify-end w-10 sm:w-12 h-full group relative shrink-0"
                          title={`${day.display} — ${day.count} (${share}%)`}
                        >
                          <span className="text-[11px] font-semibold text-[#151C24] dark:text-[#F1F5F9] tabular-nums mb-1">
                            {day.count}
                          </span>
                          <div className="w-full flex-1 flex items-end justify-center">
                            <div
                              className={`w-6 sm:w-7 rounded-t-[6px] transition-colors ${
                                isPeak
                                  ? 'bg-[#E47911] group-hover:bg-[#C7511F]'
                                  : 'bg-[#FF9900] group-hover:bg-[#E47911]'
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span
                            className="absolute -bottom-5 text-[11px] text-[#44474B] dark:text-[#B8C1CE] whitespace-nowrap tabular-nums"
                            dir="ltr"
                          >
                            {day.display.slice(0, 6)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Top Pickers & Top Products — Solid Cards with ranked rounded-2xl rows */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Top Pickers */}
            <section className="card-surface rounded-[24px] p-5 sm:p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <h3 className="font-heading text-[16px] font-bold text-[#151C24] dark:text-[#F1F5F9]">
                  {t('Top pickers', 'أكثر الـ Pickers')}
                </h3>
                <span className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                  {t('Click row for orders', 'دوس عشان تشوف أمثلة')}
                </span>
              </div>

              {summary.topPickers.length === 0 ? (
                <p className="text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE] py-10 text-center">
                  {t('No picker logins found in this period.', 'لا توجد أسماء Pickers في هذه الفترة.')}
                </p>
              ) : (
                <div className="space-y-2">
                  {visiblePickers.map((item, idx) => {
                    const barPct = Math.max(4, Math.round((item.count / maxPicker) * 100));
                    return (
                      <button
                        key={item.picker}
                        type="button"
                        onClick={() =>
                          setDrilldown({
                            kind: 'picker',
                            value: item.picker,
                            label: item.picker,
                          })
                        }
                        className="spring-press w-full text-start p-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140] hover:border-[#FF9900]/70 hover:bg-[#FFEEE0]/35 dark:hover:bg-[#2A2216] space-y-2 group"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-[#44474B] dark:text-[#B8C1CE] tabular-nums text-end shrink-0 text-xs font-medium">
                              {idx + 1}.
                            </span>
                            <span
                              className="font-mono font-semibold text-[#151C24] dark:text-[#F1F5F9] truncate"
                              dir="ltr"
                            >
                              {item.picker}
                            </span>
                            {item.topReason && (
                              <span
                                className="text-[11px] text-[#44474B] dark:text-[#B8C1CE] truncate hidden sm:inline"
                                dir="ltr"
                              >
                                · {item.topReason}
                              </span>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums shrink-0 text-xs">
                            <strong className="text-[#151C24] dark:text-[#F1F5F9] font-semibold">
                              {item.count}
                            </strong>
                            <span className="text-[#44474B] dark:text-[#B8C1CE]">
                              ({item.sharePct}%)
                            </span>
                            <ChevronRight
                              className="w-3.5 h-3.5 text-[#8D95A0] group-hover:text-[#151C24] dark:group-hover:text-white rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#E2E6EC] dark:bg-[#263140] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#FF9900] rounded-full"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                  {summary.topPickers.length > 15 && (
                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => setShowAllPickers((v) => !v)}
                        className="spring-press h-8 px-4 rounded-full bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-xs font-semibold text-[#151C24] dark:text-[#F1F5F9] hover:border-[#FF9900]"
                      >
                        {showAllPickers
                          ? t('Show top 15', 'عرض أول 15 فقط')
                          : t(
                              `Show all ${summary.topPickers.length} pickers`,
                              `عرض كل الـ Pickers (${summary.topPickers.length})`,
                            )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Top Products */}
            <section className="card-surface rounded-[24px] p-5 sm:p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <h3 className="font-heading text-[16px] font-bold text-[#151C24] dark:text-[#F1F5F9]">
                  {t('Top products', 'أكثر المنتجات')}
                </h3>
                <span className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                  {t('Click row for orders', 'دوس عشان تشوف أمثلة')}
                </span>
              </div>

              {summary.topProducts.length === 0 ? (
                <p className="text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE] py-10 text-center">
                  {t('No products found in this period.', 'لا توجد منتجات في هذه الفترة.')}
                </p>
              ) : (
                <div className="space-y-2">
                  {summary.topProducts.map((item, idx) => {
                    const barPct = Math.max(4, Math.round((item.count / maxProduct) * 100));
                    return (
                      <button
                        key={item.asin}
                        type="button"
                        onClick={() =>
                          setDrilldown({
                            kind: 'product',
                            value: item.asin,
                            label: item.product,
                            sub: item.asin,
                          })
                        }
                        className="spring-press w-full text-start p-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140] hover:border-[#8D95A0] dark:hover:border-[#64748B] space-y-2 group"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="w-5 text-[#44474B] dark:text-[#B8C1CE] tabular-nums text-end shrink-0 text-xs font-medium mt-0.5">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <div
                                className="text-[#151C24] dark:text-[#F1F5F9] font-semibold truncate"
                                title={item.product}
                              >
                                {item.product}
                              </div>
                              <div
                                className="text-[11px] font-mono text-[#44474B] dark:text-[#B8C1CE] mt-0.5"
                                dir="ltr"
                              >
                                {item.asin} · {item.pickersCount}{' '}
                                {t('picker(s)', 'Picker')}
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums shrink-0 text-xs">
                            <strong className="text-[#151C24] dark:text-[#F1F5F9] font-semibold">
                              {item.count}
                            </strong>
                            <span className="text-[#44474B] dark:text-[#B8C1CE]">
                              ({item.sharePct}%)
                            </span>
                            <ChevronRight
                              className="w-3.5 h-3.5 text-[#8D95A0] group-hover:text-[#151C24] dark:group-hover:text-white rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#E2E6EC] dark:bg-[#263140] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#131A22] dark:bg-[#CBD5E1] rounded-full"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Concession Reasons Breakdown (hidden when archive has no reason column) */}
          {summary.topReasons.length > 0 && hasRealReasons && (
            <section className="card-surface rounded-[24px] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="font-heading text-[16px] font-bold text-[#151C24] dark:text-[#F1F5F9]">
                  {t('Breakdown by reason', 'التوزيع حسب السبب')}
                </h3>
                <span className="text-xs text-[#44474B] dark:text-[#B8C1CE] tabular-nums">
                  {t('Click any reason for sample rows', 'دوس على أي سبب عشان تشوف أمثلة')} ·{' '}
                  {summary.topReasons.length}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {summary.topReasons.map((r) => {
                  const barPct = Math.max(4, Math.round((r.count / maxReason) * 100));
                  return (
                    <button
                      key={r.reason}
                      type="button"
                      onClick={() =>
                        setDrilldown({
                          kind: 'reason',
                          value: r.reason,
                          label: r.reason,
                        })
                      }
                      className="spring-press text-start p-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140] hover:border-[#146C2E]/60 dark:hover:border-[#34D399]/60 space-y-2 group"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                        <span
                          className="text-[#151C24] dark:text-[#F1F5F9] font-medium truncate"
                          dir="ltr"
                          title={r.reason}
                        >
                          {r.reason}
                        </span>
                        <span className="whitespace-nowrap tabular-nums shrink-0 text-xs">
                          <strong className="text-[#151C24] dark:text-[#F1F5F9] font-semibold">
                            {r.count}
                          </strong>{' '}
                          <span className="text-[#44474B] dark:text-[#B8C1CE]">
                            ({r.sharePct}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#E2E6EC] dark:bg-[#263140] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#146C2E] dark:bg-[#34D399] rounded-full"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Drill-down Orders Modal — Liquid Glass shell with SOLID inner table (Mockup 6) */}
      {drilldown && (
        <div
          className="animate-backdrop-fade fixed inset-0 z-50 flex items-center justify-center bg-[#0D1218]/45 backdrop-blur-[4px] p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrilldown(null);
          }}
        >
          <div className="animate-modal-pop w-full max-w-4xl glass-modal rounded-[24px] overflow-hidden flex flex-col max-h-[85vh] text-[#151C24] dark:text-[#F1F5F9]">
            <div className="px-5 sm:px-6 pt-5 pb-4 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-heading text-[18px] sm:text-[20px] font-bold tracking-tight text-[#151C24] dark:text-[#F1F5F9] truncate">
                  {drilldown.label}
                </h3>
                <div className="text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                  {drilldown.kind === 'product' && drilldown.sub && (
                    <span className="font-mono font-medium" dir="ltr">
                      {drilldown.sub} ·
                    </span>
                  )}
                  <span>
                    {drilldownRows.length}{' '}
                    {t('sample row(s) from saved stats', 'مثال من الداتا المحفوظة')}
                  </span>
                  <span>· {activePeriodDisplay}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrilldown(null)}
                aria-label={t('Close', 'اقفل')}
                className="spring-press w-9 h-9 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 sm:px-6 pb-5 flex-1 min-h-0 flex flex-col">
              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] overflow-auto flex-1">
                <table className="w-full text-xs sm:text-[13px] border-collapse min-w-[680px]">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#1A222C] border-b border-[#E2E6EC] dark:border-[#263140] text-[#44474B] dark:text-[#B8C1CE] font-semibold sticky top-0 z-10">
                      <th className="px-3.5 py-2.5 text-start whitespace-nowrap">Date</th>
                      <th className="px-3.5 py-2.5 text-start whitespace-nowrap">Order ID</th>
                      <th className="px-3.5 py-2.5 text-start whitespace-nowrap">ASIN</th>
                      <th className="px-3.5 py-2.5 text-start whitespace-nowrap">Product</th>
                      <th className="px-3.5 py-2.5 text-start whitespace-nowrap">Reason</th>
                      <th className="px-3.5 py-2.5 text-start whitespace-nowrap">Picker</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#263140]">
                    {drilldownRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-12 text-center text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE]"
                        >
                          {t(
                            'No saved rows found for this selection.',
                            'مفيش أمثلة متسجلة للاختيار ده.',
                          )}
                        </td>
                      </tr>
                    ) : (
                      drilldownRows.map((row) => (
                        <tr
                          key={row.key}
                          className="hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C] transition-colors"
                        >
                          <td
                            className="px-3.5 py-2.5 whitespace-nowrap font-mono text-xs tabular-nums text-[#151C24] dark:text-[#F1F5F9]"
                            dir="ltr"
                          >
                            {formatDisplayDate(row.shipIso)}
                          </td>
                          <td
                            className="px-3.5 py-2.5 whitespace-nowrap font-mono text-xs font-medium text-[#151C24] dark:text-[#F1F5F9]"
                            dir="ltr"
                          >
                            <button
                              type="button"
                              onClick={() => void handleCopyId(row.orderId)}
                              title={t('Click to copy Order ID', 'دوس عشان تنسخ Order ID')}
                              className="inline-flex items-center gap-1 hover:text-[#E47911] dark:hover:text-[#FF9900]"
                            >
                              <span>{row.orderId || '—'}</span>
                              {copiedId === row.orderId && (
                                <Check
                                  className="w-3.5 h-3.5 text-[#146C2E] dark:text-[#A7F3D0]"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          </td>
                          <td
                            className="px-3.5 py-2.5 whitespace-nowrap font-mono text-xs text-[#151C24] dark:text-[#F1F5F9]"
                            dir="ltr"
                          >
                            {row.asin || '—'}
                          </td>
                          <td
                            className="px-3.5 py-2.5 max-w-[240px] truncate text-[#151C24] dark:text-[#F1F5F9]"
                            title={row.product}
                          >
                            {row.product || '—'}
                          </td>
                          <td
                            className="px-3.5 py-2.5 whitespace-nowrap font-mono text-xs text-[#151C24] dark:text-[#F1F5F9]"
                            dir="ltr"
                          >
                            {row.concessionReason || '—'}
                          </td>
                          <td
                            className="px-3.5 py-2.5 whitespace-nowrap font-mono text-xs text-[#151C24] dark:text-[#F1F5F9]"
                            dir="ltr"
                          >
                            {row.picker || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload History & Undo Modal — Liquid Glass shell with SOLID inner list */}
      {historyOpen && (
        <div
          className="animate-backdrop-fade fixed inset-0 z-50 flex items-center justify-center bg-[#0D1218]/45 backdrop-blur-[4px] p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryOpen(false);
          }}
        >
          <div className="animate-modal-pop w-full max-w-2xl glass-modal rounded-[24px] overflow-hidden flex flex-col max-h-[82vh] text-[#151C24] dark:text-[#F1F5F9]">
            <div className="px-5 sm:px-6 pt-5 pb-4 flex items-start justify-between gap-3 shrink-0">
              <div>
                <h3 className="font-heading text-[18px] sm:text-[20px] font-bold tracking-tight text-[#151C24] dark:text-[#F1F5F9]">
                  {t('Upload history', 'سجل الرفعات')}{' '}
                  <span className="font-mono text-sm font-medium text-[#44474B] dark:text-[#B8C1CE]" dir="ltr">
                    · {branch}
                  </span>
                </h3>
                <p className="text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE] mt-0.5">
                  {t(
                    'Undo any mistaken upload to remove the lines it added.',
                    'تقدر تتراجع عن أي رفعة غلط وتمسح السطور اللي أضافتها.',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label={t('Close', 'إغلاق')}
                className="spring-press w-9 h-9 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 sm:px-6 pb-5 flex-1 min-h-0 flex flex-col">
              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] overflow-auto flex-1 divide-y divide-[#E2E6EC] dark:divide-[#263140]">
                {uploadLogs.map((log) => (
                  <div
                    key={log.batchId}
                    className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-[13px] ${
                      log.status === 'undone'
                        ? 'opacity-65 bg-[#F8FAFC] dark:bg-[#1A222C]'
                        : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div
                        className="font-semibold text-[#151C24] dark:text-[#F1F5F9] truncate"
                        title={log.fileName}
                        dir="ltr"
                      >
                        {log.fileName}
                      </div>
                      <div className="text-xs text-[#44474B] dark:text-[#B8C1CE] tabular-nums">
                        +{log.addedCount} {t('added', 'جديد')} · {log.duplicateCount}{' '}
                        {t('dup', 'مكرر')}
                        {log.enrichedCount > 0
                          ? ` · ${log.enrichedCount} ${t('enriched', 'مُكمّل')}`
                          : ''}
                        {log.dateConflictCount > 0
                          ? ` · ${log.dateConflictCount} ${t('date shift', 'تاريخ مختلف')}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {log.status === 'undone' ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#E8ECF2] dark:bg-[#263140] text-[#44474B] dark:text-[#B8C1CE] text-[11px] font-semibold">
                          {t('Undone', 'تم التراجع')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onUndoBatch(log.batchId)}
                          className="spring-press h-8 px-3.5 rounded-full bg-[#FFDAD6]/75 dark:bg-[#5C1414] border border-[#BA1A1A]/25 dark:border-[#FECACA]/25 hover:bg-[#FFDAD6] dark:hover:bg-[#7A1B1B] text-[#BA1A1A] dark:text-[#FECACA] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('Undo', 'تراجع')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
