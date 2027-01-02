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
  RefreshCw,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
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

import type { AccessStatus } from '../lib/access';

export interface CloudAuthInfo {
  uid: string;
  label: string;
}

interface StatsViewProps {
  branch: string;
  statsStore: BranchStatsStore;
  latestOutput: ReconOutput | null;
  cloudUser: CloudAuthInfo | null;
  accessStatus: AccessStatus;
  canAccessBranch: boolean;
  cloudSyncing: boolean;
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
  cloudUser,
  accessStatus,
  canAccessBranch,
  cloudSyncing,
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

  const summary = useMemo(
    () =>
      computeBranchStats(
        statsStore.entries,
        range,
        latestOutput,
        selectedMonth || null,
        hasAnyRealReasonsInStore ? reasonScope : 'all',
      ),
    [statsStore.entries, range, latestOutput, selectedMonth, reasonScope, hasAnyRealReasonsInStore],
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
    <div className="space-y-4">
      {/* Header Control Bar */}
      <div className="card-surface rounded-lg overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="h-8 px-2.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
              <span>{t('Back', 'رجوع')}</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h2 className="text-[16px] font-semibold text-[#0F1111] tracking-tight">
                  {t('Branch Stats', 'إحصائيات الفرع')}
                </h2>
                <span className="font-mono text-sm font-medium text-[#565959]" dir="ltr">
                  {branch}
                </span>
                <span className="text-xs text-[#7B8289]">· {activePeriodDisplay}</span>
              </div>
              {summary.hasSampleOnly && (
                <p className="text-[11px] text-[#7A4F01]">
                  {t(
                    'Sample preview only — uploading real Concession files replaces this automatically.',
                    'دي بيانات تجربة بس — أول ما ترفع ملفات Concession حقيقية هتتبدل لوحدها.',
                  )}
                </p>
              )}
            </div>
          </div>

          {/* Right Filters: Quick Ranges + Month Selector + Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              className="inline-flex rounded-md border border-[#D7DDE2] bg-[#F3F5F7] p-0.5"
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
                    className={`h-7 px-3 text-xs rounded-sm transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#0F1111] font-semibold shadow-2xs border border-[#D7DDE2]'
                        : 'text-[#565959] hover:text-[#0F1111] border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {availableMonths.length > 0 && (
              <div className="relative flex items-center">
                <Calendar
                  className="w-3.5 h-3.5 text-[#565959] absolute start-2.5 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  value={range === 'month' ? selectedMonth : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setSelectedMonth('');
                      setRange('all');
                    } else {
                      setSelectedMonth(val);
                      setRange('month');
                    }
                  }}
                  aria-label={t('Filter by month', 'اختر شهراً')}
                  className={`h-8 ps-8 pe-7 text-xs rounded-md border transition-colors focus:outline-none focus:border-[#E47911] ${
                    range === 'month'
                      ? 'bg-[#FFF4E0] border-[#FF9900] text-[#0F1111] font-semibold'
                      : 'bg-white border-[#D7DDE2] hover:border-[#B5BEC6] text-[#0F1111]'
                  }`}
                >
                  <option value="">{t('Select month...', 'اختر شهراً...')}</option>
                  {availableMonths.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} ({m.count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              disabled={summary.totalLines === 0}
              onClick={() => downloadBranchStatsCsv(branch, activePeriodLabel, summary)}
              className="h-8 px-3 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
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
                className="h-8 w-8 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#FFF3F0] hover:border-[#F5C2C7] text-[#565959] hover:text-[#B12704] inline-flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Secondary Tools Strip: Cloud Sync + Reason Scope + History + Import CSV */}
        <div className="px-4 py-2 bg-[#F9FAFB] border-t border-[#EAEDED] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {cloudUser ? (
              <>
                {canAccessBranch ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-[#067D62] font-medium">
                      <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('Shared cloud sync on', 'المزامنة المشتركة شغالة')}</span>
                    </span>
                    <span className="text-[#7B8289] hidden sm:inline">· {cloudUser.label}</span>
                    <button
                      type="button"
                      disabled={cloudSyncing}
                      onClick={onSyncNow}
                      className="h-7 px-2.5 rounded bg-white border border-[#D7DDE2] hover:bg-[#F3F5F7] text-[#0F1111] font-medium inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${cloudSyncing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{cloudSyncing ? t('Syncing...', 'بيزامن...') : t('Sync', 'مزامنة')}</span>
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[#B12704] font-medium">
                    <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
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
                  className="h-7 px-2 rounded hover:bg-[#EEF1F3] text-[#565959] hover:text-[#0F1111] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <LogOut className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('Sign out', 'خروج')}</span>
                </button>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 text-[#565959]">
                  <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Saved locally on this browser', 'متحفظ على المتصفح ده بس')}</span>
                </span>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="h-7 px-2.5 rounded bg-[#232F3E] hover:bg-[#131921] text-white font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Cloud className="w-3 h-3 text-[#FF9900]" aria-hidden="true" />
                  <span>{t('Sign in to sync', 'سجل دخول عشان تزامن')}</span>
                </button>
              </>
            )}

            {dateConflicts > 0 && (
              <span
                className="text-[11px] text-[#92400E] tabular-nums"
                title={t(
                  'Same Order ID + ASIN appeared with two different ship dates across uploads',
                  'نفس الـ Order ID والـ ASIN ظهروا بتاريخين مختلفين بين الملفات — اتحفظ أقدم تاريخ',
                )}
              >
                · {dateConflicts} {t('date-shift pair(s)', 'طلب بتاريخ مختلف')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasAnyRealReasonsInStore && (
              <div className="inline-flex rounded border border-[#D7DDE2] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setReasonScope('all')}
                  className={`h-6 px-2 text-[11px] rounded-sm whitespace-nowrap ${
                    reasonScope === 'all'
                      ? 'bg-[#232F3E] text-white font-medium'
                      : 'text-[#565959] hover:text-[#0F1111]'
                  }`}
                >
                  {t('All reasons', 'كل الأسباب')}
                </button>
                <button
                  type="button"
                  onClick={() => setReasonScope('core')}
                  className={`h-6 px-2 text-[11px] rounded-sm whitespace-nowrap ${
                    reasonScope === 'core'
                      ? 'bg-[#232F3E] text-white font-medium'
                      : 'text-[#565959] hover:text-[#0F1111]'
                  }`}
                >
                  {t('Core 14', 'الأساسية 14')}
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
              className="h-7 px-2.5 rounded bg-white border border-[#D7DDE2] hover:bg-[#F3F5F7] text-[#0F1111] font-medium inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Upload className="w-3 h-3" aria-hidden="true" />
              <span>{t('Import CSV', 'استيراد CSV')}</span>
            </button>

            {uploadLogs.length > 0 && (
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="h-7 px-2.5 rounded bg-white border border-[#D7DDE2] hover:bg-[#F3F5F7] text-[#0F1111] font-medium inline-flex items-center gap-1 whitespace-nowrap tabular-nums"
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

      {/* Empty State */}
      {statsStore.entries.length === 0 ? (
        <section className="card-surface rounded-lg px-6 py-16 text-center">
          <div className="mx-auto w-12 h-12 rounded-lg bg-[#F4F6F8] border border-[#E2E6EA] flex items-center justify-center mb-3.5">
            <BarChart3 className="w-5 h-5 text-[#565959]" aria-hidden="true" />
          </div>
          <h3 className="text-[15px] font-semibold text-[#0F1111] mb-1">
            {t(`No stats recorded for ${branch} yet`, `لسه مفيش إحصائيات متسجلة لفرع ${branch}`)}
          </h3>
          <p className="text-xs sm:text-[13px] text-[#565959] max-w-md mx-auto">
            {t(
              'Every Concession file you upload (daily, weekly, or full month) is automatically added here without duplicates.',
              'أي ملف Concession هترفعه (يومي أو أسبوعي أو شهر كامل) بيتحفظ هنا لوحده من غير أي تكرار.',
            )}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => importCsvRef.current?.click()}
              className="h-8 px-3.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Import history CSV', 'استيراد أرشيف CSV')}</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="card-surface rounded-lg p-4 hover:border-[#BFC8D1] transition-colors">
              <div className="text-xs font-medium text-[#565959] mb-1.5">
                {t('Concession lines', 'إجمالي سطور الـ Concession')}
              </div>
              <div className="text-[28px] leading-none font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.totalLines.toLocaleString()}
              </div>
              <div className="text-xs text-[#6B7280] mt-2 tabular-nums">
                {summary.uniqueOrders.toLocaleString()} {t('orders', 'طلب')} ·{' '}
                {summary.linesPerOrder} {t('/ order', '/ طلب')}
              </div>
            </div>

            <div className="card-surface rounded-lg p-4 hover:border-[#BFC8D1] transition-colors">
              <div className="text-xs font-medium text-[#565959] mb-1.5">
                {t('Affected pickers', 'الـ Pickers المتأثرين')}
              </div>
              <div className="text-[28px] leading-none font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.uniquePickers.toLocaleString()}
              </div>
              <div className="text-xs text-[#6B7280] mt-2 truncate tabular-nums">
                {summary.topPickers[0] ? (
                  <>
                    {t('Top:', 'الأعلى:')}{' '}
                    <span className="font-mono text-[#0F1111]">{summary.topPickers[0].picker}</span>{' '}
                    ({summary.topPickers[0].count})
                  </>
                ) : (
                  '—'
                )}
              </div>
            </div>

            <div className="card-surface rounded-lg p-4 hover:border-[#BFC8D1] transition-colors">
              <div className="text-xs font-medium text-[#565959] mb-1.5">
                {t('Affected products', 'المنتجات المتأثرة')}
              </div>
              <div className="text-[28px] leading-none font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.uniqueProducts.toLocaleString()}
              </div>
              <div className="text-xs text-[#6B7280] mt-2 tabular-nums">
                {summary.repeatAsinCount} {t('repeat ASINs (2+)', 'منتجات متكررة (2+)')}
              </div>
            </div>

            <div className="card-surface rounded-lg p-4 hover:border-[#BFC8D1] transition-colors">
              <div className="text-xs font-medium text-[#565959] mb-1.5">
                {t('Days tracked', 'الأيام المتسجلة')}
              </div>
              <div className="text-[28px] leading-none font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.daysCovered.toLocaleString()}
              </div>
              <div className="text-xs text-[#6B7280] mt-2 truncate tabular-nums">
                {summary.peakDay
                  ? `${t('Peak:', 'الذروة:')} ${summary.peakDay.display} (${summary.peakDay.count})`
                  : '—'}
              </div>
            </div>
          </div>

          {/* Daily Trend Chart */}
          {summary.dailyTrend.length > 0 && (
            <section className="card-surface rounded-lg p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F1111]">
                    {t('Daily trend', 'التوزيع اليومي')}
                  </h3>
                  <p className="text-[11px] text-[#6B7280]">
                    {t(
                      'All unique Concession lines tracked from your uploads — duplicates skipped automatically.',
                      'كل سطور الـ Concession الفريدة من الملفات اللي رفعتها — المكرر بيتشال لوحده.',
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs text-[#565959] tabular-nums">
                  {statsStore.duplicatesSkipped > 0 && (
                    <span>
                      {statsStore.duplicatesSkipped.toLocaleString()}{' '}
                      {t('duplicates skipped', 'مكرر اتشال')}
                    </span>
                  )}
                  {summary.matchRatePct !== null && (
                    <span>
                      {t('Match rate:', 'نسبة المطابقة:')}{' '}
                      <strong className="text-[#067D62]">{summary.matchRatePct}%</strong>
                    </span>
                  )}
                </div>
              </div>

              <div ref={trendScrollRef} className="overflow-x-auto pb-1">
                <div className="relative pt-5 pb-6 min-w-full w-max">
                  {/* Subtle horizontal grid lines */}
                  <div className="absolute inset-x-0 top-5 bottom-6 pointer-events-none flex flex-col justify-between">
                    <div className="border-t border-dashed border-[#E5E8EC]" />
                    <div className="border-t border-dashed border-[#E5E8EC]" />
                    <div className="border-t border-dashed border-[#E5E8EC]" />
                    <div className="border-t border-[#D7DDE2]" />
                  </div>

                  <div
                    className={`relative flex items-end h-36 px-1 ${
                      isDenseTrend ? 'gap-[3px]' : 'gap-2.5'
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
                            className={`flex flex-col items-center justify-end w-2 h-full group relative shrink-0 ${
                              isMonthStart && idx > 0 ? 'ms-2' : ''
                            }`}
                            title={`${day.display} — ${day.count} (${share}%)`}
                          >
                            {isMonthStart && idx > 0 && (
                              <div
                                className="absolute -start-1.5 top-0 bottom-0 border-s border-dashed border-[#D7DDE2] pointer-events-none"
                                aria-hidden="true"
                              />
                            )}
                            {isPeak && (
                              <span className="text-[10px] font-semibold text-[#C7511F] tabular-nums mb-0.5 absolute -top-4 whitespace-nowrap">
                                {day.count}
                              </span>
                            )}
                            <div className="w-full flex-1 flex items-end justify-center">
                              <div
                                className={`w-1.5 rounded-t-[2px] transition-colors ${
                                  isPeak
                                    ? 'bg-[#E47911] group-hover:bg-[#C7511F]'
                                    : 'bg-[#FF9900] group-hover:bg-[#E47911]'
                                }`}
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            {isMonthStart && (
                              <span
                                className="absolute -bottom-5 start-0 text-[10px] font-medium text-[#565959] whitespace-nowrap"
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
                          <span className="text-[10px] sm:text-[11px] font-semibold text-[#0F1111] tabular-nums mb-1">
                            {day.count}
                          </span>
                          <div className="w-full flex-1 flex items-end justify-center">
                            <div
                              className={`w-6 sm:w-7 rounded-t-[3px] transition-colors ${
                                isPeak
                                  ? 'bg-[#E47911] group-hover:bg-[#C7511F]'
                                  : 'bg-[#FF9900] group-hover:bg-[#E47911]'
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span
                            className="absolute -bottom-5 text-[10px] text-[#565959] whitespace-nowrap tabular-nums"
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

          {/* Top Pickers & Top Products */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Top Pickers */}
            <section className="card-surface rounded-lg p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Top pickers', 'أكثر الـ Pickers')}
                </h3>
                <span className="text-[11px] text-[#6B7280]">
                  {t('Click row for orders', 'دوس عشان تشوف أمثلة')}
                </span>
              </div>

              {summary.topPickers.length === 0 ? (
                <p className="text-xs text-[#565959] py-8 text-center">
                  {t('No picker logins found in this period.', 'لا توجد أسماء Pickers في هذه الفترة.')}
                </p>
              ) : (
                <div className="divide-y divide-[#F0F2F4]">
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
                        className="w-full text-start py-2.5 px-2 -mx-2 rounded-md hover:bg-[#F7F9FB] transition-colors space-y-1.5 group"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-[#7B8289] tabular-nums text-end shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="font-mono font-semibold text-[#0F1111] truncate" dir="ltr">
                              {item.picker}
                            </span>
                            {item.topReason && (
                              <span
                                className="text-[11px] text-[#6B7280] truncate hidden sm:inline"
                                dir="ltr"
                              >
                                · {item.topReason}
                              </span>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums shrink-0">
                            <strong className="text-[#0F1111]">{item.count}</strong>
                            <span className="text-[#6B7280]">({item.sharePct}%)</span>
                            <ChevronRight
                              className="w-3.5 h-3.5 text-[#B5BEC6] group-hover:text-[#0F1111] rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#EEF1F3] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#FF9900] rounded-full"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                  {summary.topPickers.length > 15 && (
                    <div className="pt-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => setShowAllPickers((v) => !v)}
                        className="text-xs font-medium text-[#007185] hover:text-[#C7511F] hover:underline"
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
            <section className="card-surface rounded-lg p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Top products', 'أكثر المنتجات')}
                </h3>
                <span className="text-[11px] text-[#6B7280]">
                  {t('Click row for orders', 'دوس عشان تشوف أمثلة')}
                </span>
              </div>

              {summary.topProducts.length === 0 ? (
                <p className="text-xs text-[#565959] py-8 text-center">
                  {t('No products found in this period.', 'لا توجد منتجات في هذه الفترة.')}
                </p>
              ) : (
                <div className="divide-y divide-[#F0F2F4]">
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
                        className="w-full text-start py-2.5 px-2 -mx-2 rounded-md hover:bg-[#F7F9FB] transition-colors space-y-1.5 group"
                      >
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-[#7B8289] tabular-nums text-end shrink-0">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <div className="text-[#0F1111] font-medium truncate" title={item.product}>
                                {item.product}
                              </div>
                              <div className="text-[11px] font-mono text-[#6B7280]" dir="ltr">
                                {item.asin} · {item.pickersCount}{' '}
                                {t('picker(s)', 'Picker')}
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums shrink-0">
                            <strong className="text-[#0F1111]">{item.count}</strong>
                            <span className="text-[#6B7280]">({item.sharePct}%)</span>
                            <ChevronRight
                              className="w-3.5 h-3.5 text-[#B5BEC6] group-hover:text-[#0F1111] rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#EEF1F3] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#232F3E] rounded-full"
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
            <section className="card-surface rounded-lg p-5">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Breakdown by reason', 'التوزيع حسب السبب')}
                </h3>
                <span className="text-[11px] text-[#6B7280] tabular-nums">
                  {t('Click any reason for sample rows', 'دوس على أي سبب عشان تشوف أمثلة')} · {summary.topReasons.length}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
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
                      className="text-start py-1.5 px-2 -mx-2 rounded-md hover:bg-[#F7F9FB] transition-colors space-y-1 group"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#0F1111] truncate" dir="ltr" title={r.reason}>
                          {r.reason}
                        </span>
                        <span className="whitespace-nowrap tabular-nums shrink-0">
                          <strong className="text-[#0F1111]">{r.count}</strong>{' '}
                          <span className="text-[#6B7280]">({r.sharePct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#EEF1F3] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#067D62] rounded-full"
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

      {/* Drill-down Orders Modal */}
      {drilldown && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrilldown(null);
          }}
        >
          <div className="w-full max-w-4xl bg-white border border-[#D7DDE2] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="px-5 py-3.5 bg-[#F7F8FA] border-b border-[#D7DDE2] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-[#0F1111] truncate">
                  {drilldown.label}
                </h3>
                <div className="text-xs text-[#565959] tabular-nums flex items-center gap-2">
                  {drilldown.kind === 'product' && drilldown.sub && (
                    <span className="font-mono" dir="ltr">
                      {drilldown.sub} ·
                    </span>
                  )}
                  <span>
                    {drilldownRows.length} {t('sample row(s) from saved stats', 'مثال من الداتا المحفوظة')}
                  </span>
                  <span>· {activePeriodDisplay}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrilldown(null)}
                aria-label={t('Close', 'اقفل')}
                className="p-1 text-[#565959] hover:text-[#0F1111] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-auto flex-1">
              <table className="w-full text-xs border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-[#FAFAFB] border-b border-[#D7DDE2] text-[#565959] font-semibold sticky top-0">
                    <th className="px-3 py-2.5 text-start whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 text-start whitespace-nowrap">Order ID</th>
                    <th className="px-3 py-2.5 text-start whitespace-nowrap">ASIN</th>
                    <th className="px-3 py-2.5 text-start whitespace-nowrap">Product</th>
                    <th className="px-3 py-2.5 text-start whitespace-nowrap">Reason</th>
                    <th className="px-3 py-2.5 text-start whitespace-nowrap">Picker</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF2F4]">
                  {drilldownRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#565959]">
                        {t('No saved rows found for this selection.', 'مفيش أمثلة متسجلة للاختيار ده.')}
                      </td>
                    </tr>
                  ) : (
                    drilldownRows.map((row) => (
                      <tr key={row.key} className="hover:bg-[#F7F9FB]">
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums text-[#0F1111]" dir="ltr">
                          {formatDisplayDate(row.shipIso)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono" dir="ltr">
                          <button
                            type="button"
                            onClick={() => void handleCopyId(row.orderId)}
                            title={t('Click to copy Order ID', 'دوس عشان تنسخ Order ID')}
                            className="inline-flex items-center gap-1 hover:text-[#007185]"
                          >
                            <span>{row.orderId || '—'}</span>
                            {copiedId === row.orderId && (
                              <Check className="w-3 h-3 text-[#067D62]" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                          {row.asin || '—'}
                        </td>
                        <td className="px-3 py-2 max-w-[240px] truncate text-[#0F1111]" title={row.product}>
                          {row.product || '—'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-[#0F1111]" dir="ltr">
                          {row.concessionReason || '—'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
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
      )}

      {/* Upload History & Undo Modal */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryOpen(false);
          }}
        >
          <div className="w-full max-w-2xl bg-white border border-[#D7DDE2] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-3.5 bg-[#F7F8FA] border-b border-[#D7DDE2] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-[15px] font-semibold text-[#0F1111]">
                  {t('Upload history', 'سجل الرفعات')} · {branch}
                </h3>
                <p className="text-xs text-[#565959]">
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
                className="p-1 text-[#565959] hover:text-[#0F1111] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto flex-1 divide-y divide-[#EFF2F4]">
              {uploadLogs.map((log) => (
                <div
                  key={log.batchId}
                  className={`px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                    log.status === 'undone' ? 'opacity-60 bg-[#FAFAFB]' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-medium text-[#0F1111] truncate" title={log.fileName}>
                      {log.fileName}
                    </div>
                    <div className="text-[11px] text-[#565959] tabular-nums">
                      +{log.addedCount} {t('added', 'جديد')} · {log.duplicateCount}{' '}
                      {t('dup', 'مكرر')}
                      {log.enrichedCount > 0 ? ` · ${log.enrichedCount} ${t('enriched', 'مُكمّل')}` : ''}
                      {log.dateConflictCount > 0
                        ? ` · ${log.dateConflictCount} ${t('date shift', 'تاريخ مختلف')}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {log.status === 'undone' ? (
                      <span className="text-[11px] text-[#7B8289]">{t('Undone', 'تم التراجع')}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUndoBatch(log.batchId)}
                        className="h-7 px-2.5 rounded bg-white border border-[#D7DDE2] hover:bg-[#FFF3F0] hover:border-[#F5C2C7] text-[#B12704] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Undo2 className="w-3 h-3" aria-hidden="true" />
                        <span>{t('Undo', 'تراجع')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
