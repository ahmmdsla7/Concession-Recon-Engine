import { ArrowLeft, BarChart3, Download, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import {
  computeBranchStats,
  downloadBranchStatsCsv,
  type StatsRange,
} from '../lib/stats';
import type { BranchStatsStore, ReconOutput } from '../types';

interface StatsViewProps {
  branch: string;
  statsStore: BranchStatsStore;
  latestOutput: ReconOutput | null;
  onBack: () => void;
  onRequestClearStats: () => void;
}

export function StatsView({
  branch,
  statsStore,
  latestOutput,
  onBack,
  onRequestClearStats,
}: StatsViewProps) {
  const { t } = useI18n();
  const [range, setRange] = useState<StatsRange>('all');

  const summary = useMemo(
    () => computeBranchStats(statsStore.entries, range, latestOutput),
    [statsStore.entries, range, latestOutput],
  );

  const rangeOptions: { id: StatsRange; label: string }[] = [
    { id: 'all', label: t('All time', 'الكل') },
    { id: '30d', label: t('30 days', '30 يوم') },
    { id: '7d', label: t('7 days', '7 أيام') },
  ];

  const maxDaily = useMemo(
    () => Math.max(1, ...summary.dailyTrend.map((d) => d.count)),
    [summary.dailyTrend],
  );
  const maxPicker = summary.topPickers[0]?.count ?? 1;
  const maxProduct = summary.topProducts[0]?.count ?? 1;
  const maxReason = summary.topReasons[0]?.count ?? 1;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            <h2 className="text-[17px] font-semibold text-[#0F1111] tracking-tight flex items-center gap-2">
              <span>{t('Branch Stats', 'إحصائيات الفرع')}</span>
              <span className="font-mono text-[#565959] font-medium" dir="ltr">
                {branch}
              </span>
            </h2>
            {summary.hasSampleOnly && (
              <p className="text-xs text-[#7A4F01]">
                {t(
                  'Showing sample preview data. Uploading real files replaces this automatically.',
                  'تعرض بيانات تجريبية. رفع ملفات حقيقية يستبدلها تلقائياً.',
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex rounded-md border border-[#D7DDE2] bg-[#F3F5F7] p-0.5"
            role="tablist"
            aria-label={t('Date range', 'النطاق الزمني')}
          >
            {rangeOptions.map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRange(opt.id)}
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

          <button
            type="button"
            disabled={summary.totalLines === 0}
            onClick={() => downloadBranchStatsCsv(branch, range, summary)}
            className="h-8 px-3 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#F7F8FA] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('Export CSV', 'تصدير CSV')}</span>
          </button>

          {statsStore.entries.length > 0 && (
            <button
              type="button"
              onClick={onRequestClearStats}
              className="h-8 px-2.5 rounded-md bg-white border border-[#D7DDE2] hover:bg-[#FFF3F0] hover:border-[#F5C2C7] text-[#565959] hover:text-[#B12704] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Clear', 'مسح')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {statsStore.entries.length === 0 ? (
        <section className="card-surface rounded-lg px-6 py-16 text-center">
          <div className="mx-auto w-11 h-11 rounded-lg bg-[#F4F6F8] border border-[#E2E6EA] flex items-center justify-center mb-3.5">
            <BarChart3 className="w-5 h-5 text-[#565959]" aria-hidden="true" />
          </div>
          <h3 className="text-[15px] font-semibold text-[#0F1111] mb-1">
            {t(`No stats recorded for ${branch} yet`, `لا توجد إحصائيات محفوظة للفرع ${branch} بعد`)}
          </h3>
          <p className="text-xs sm:text-[13px] text-[#565959] max-w-md mx-auto">
            {t(
              'Import Concession files in the workspace to build deduplicated lifetime analytics for this branch.',
              'ارفع ملفات Concession في الصفحة الرئيسية لبناء إحصائيات دقيقة بدون تكرار لهذا الفرع.',
            )}
          </p>
        </section>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="card-surface rounded-lg p-4">
              <div className="text-xs text-[#565959] mb-1">
                {t('Concession lines', 'إجمالي سطور الامتياز')}
              </div>
              <div className="text-2xl font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.totalLines.toLocaleString()}
              </div>
              <div className="text-xs text-[#565959] mt-1 tabular-nums">
                {summary.uniqueOrders.toLocaleString()} {t('orders', 'طلب')} ·{' '}
                {summary.linesPerOrder} {t('/ order', '/ طلب')}
              </div>
            </div>

            <div className="card-surface rounded-lg p-4">
              <div className="text-xs text-[#565959] mb-1">
                {t('Affected pickers', 'الـ Pickers المتأثرين')}
              </div>
              <div className="text-2xl font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.uniquePickers.toLocaleString()}
              </div>
              <div className="text-xs text-[#565959] mt-1 tabular-nums">
                {summary.topPickers[0]
                  ? `${t('Top:', 'الأعلى:')} ${summary.topPickers[0].picker} (${summary.topPickers[0].count})`
                  : '—'}
              </div>
            </div>

            <div className="card-surface rounded-lg p-4">
              <div className="text-xs text-[#565959] mb-1">
                {t('Affected products', 'المنتجات المتأثرة')}
              </div>
              <div className="text-2xl font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.uniqueProducts.toLocaleString()}
              </div>
              <div className="text-xs text-[#565959] mt-1 tabular-nums">
                {summary.repeatAsinCount} {t('repeat ASINs (2+)', 'منتجات متكررة (2+)')}
              </div>
            </div>

            <div className="card-surface rounded-lg p-4">
              <div className="text-xs text-[#565959] mb-1">
                {t('Days tracked', 'الأيام المسجلة')}
              </div>
              <div className="text-2xl font-semibold text-[#0F1111] tabular-nums tracking-tight">
                {summary.daysCovered.toLocaleString()}
              </div>
              <div className="text-xs text-[#565959] mt-1 tabular-nums">
                {summary.peakDay
                  ? `${t('Peak:', 'الذروة:')} ${summary.peakDay.display} (${summary.peakDay.count})`
                  : summary.matchRatePct !== null
                    ? `${t('Match rate:', 'المطابقة:')} ${summary.matchRatePct}%`
                    : '—'}
              </div>
            </div>
          </div>

          {/* Deduplication Note Line (quiet, factual, no pills) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#565959]">
            <span>
              {t(
                'Deduplicated automatically by Warehouse + Order ID + ASIN + Date across all uploads.',
                'يتم منع التكرار تلقائياً عبر الفرع + رقم الطلب + ASIN + التاريخ بين جميع الملفات المرفوعة.',
              )}
            </span>
            {statsStore.duplicatesSkipped > 0 && (
              <span className="tabular-nums">
                {statsStore.duplicatesSkipped.toLocaleString()}{' '}
                {t('duplicate lines ignored', 'سطر مكرر تم تجاهله')}
              </span>
            )}
          </div>

          {/* Daily Trend */}
          {summary.dailyTrend.length > 0 && (
            <section className="card-surface rounded-lg p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Daily trend', 'التوزيع اليومي')}
                </h3>
                {summary.matchRatePct !== null && (
                  <span className="text-xs text-[#565959] tabular-nums">
                    {t('Latest match rate:', 'نسبة المطابقة الحالية:')}{' '}
                    <strong className="text-[#067D62]">{summary.matchRatePct}%</strong>
                  </span>
                )}
              </div>

              <div className="overflow-x-auto pb-1">
                <div className="flex items-end gap-2 h-36 min-w-max">
                  {summary.dailyTrend.map((day) => {
                    const heightPct = Math.max(8, Math.round((day.count / maxDaily) * 100));
                    const isPeak = summary.peakDay?.iso === day.iso && summary.dailyTrend.length > 1;
                    return (
                      <div
                        key={day.iso}
                        className="flex flex-col items-center justify-end gap-1.5 w-14 h-full group"
                        title={`${day.display}: ${day.count}`}
                      >
                        <span className="text-[11px] font-medium text-[#0F1111] tabular-nums">
                          {day.count}
                        </span>
                        <div className="w-full flex-1 flex items-end justify-center">
                          <div
                            className={`w-8 rounded-t-sm transition-colors ${
                              isPeak
                                ? 'bg-[#E47911] group-hover:bg-[#C7511F]'
                                : 'bg-[#FF9900] group-hover:bg-[#E47911]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span
                          className="text-[10px] text-[#565959] whitespace-nowrap tabular-nums"
                          dir="ltr"
                        >
                          {day.display.slice(0, 6)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* Top Pickers & Top Products */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Top Pickers */}
            <section className="card-surface rounded-lg p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Top pickers', 'أكثر الـ Pickers تسجيلاً للـ Concession')}
                </h3>
                <span className="text-xs text-[#565959] tabular-nums">
                  {summary.topPickers.length}
                </span>
              </div>

              {summary.topPickers.length === 0 ? (
                <p className="text-xs text-[#565959] py-6 text-center">
                  {t('No picker logins found in these rows.', 'لا توجد أسماء Pickers في هذه البيانات.')}
                </p>
              ) : (
                <div className="divide-y divide-[#F0F2F4]">
                  {summary.topPickers.map((item, idx) => {
                    const barPct = Math.max(4, Math.round((item.count / maxPicker) * 100));
                    return (
                      <div key={item.picker} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-[#7B8289] tabular-nums text-end shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="font-mono font-medium text-[#0F1111] truncate" dir="ltr">
                              {item.picker}
                            </span>
                            {item.topReason && (
                              <span
                                className="text-[11px] text-[#7B8289] truncate hidden sm:inline"
                                dir="ltr"
                                title={item.topReason}
                              >
                                · {item.topReason}
                              </span>
                            )}
                          </div>
                          <span className="whitespace-nowrap tabular-nums shrink-0">
                            <strong className="text-[#0F1111]">{item.count}</strong>{' '}
                            <span className="text-[#565959]">({item.sharePct}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#EEF1F3] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#FF9900] rounded-full"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Top Products */}
            <section className="card-surface rounded-lg p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Top products', 'أكثر المنتجات تسجيلاً للـ Concession')}
                </h3>
                <span className="text-xs text-[#565959] tabular-nums">
                  {summary.topProducts.length}
                </span>
              </div>

              {summary.topProducts.length === 0 ? (
                <p className="text-xs text-[#565959] py-6 text-center">
                  {t('No products found in these rows.', 'لا توجد منتجات في هذه البيانات.')}
                </p>
              ) : (
                <div className="divide-y divide-[#F0F2F4]">
                  {summary.topProducts.map((item, idx) => {
                    const barPct = Math.max(4, Math.round((item.count / maxProduct) * 100));
                    return (
                      <div key={item.asin} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-[#7B8289] tabular-nums text-end shrink-0">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <div className="text-[#0F1111] font-medium truncate" title={item.product}>
                                {item.product}
                              </div>
                              <div className="text-[11px] font-mono text-[#7B8289]" dir="ltr">
                                {item.asin} · {item.pickersCount}{' '}
                                {t('picker(s)', 'Picker')}
                              </div>
                            </div>
                          </div>
                          <span className="whitespace-nowrap tabular-nums shrink-0">
                            <strong className="text-[#0F1111]">{item.count}</strong>{' '}
                            <span className="text-[#565959]">({item.sharePct}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#EEF1F3] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#232F3E] rounded-full"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Concession Reasons Breakdown */}
          {summary.topReasons.length > 0 && (
            <section className="card-surface rounded-lg p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold text-[#0F1111]">
                  {t('Breakdown by reason', 'التوزيع حسب السبب')}
                </h3>
                <span className="text-xs text-[#565959] tabular-nums">
                  {summary.topReasons.length}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3">
                {summary.topReasons.map((r) => {
                  const barPct = Math.max(4, Math.round((r.count / maxReason) * 100));
                  return (
                    <div key={r.reason} className="space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#0F1111] truncate" dir="ltr" title={r.reason}>
                          {r.reason}
                        </span>
                        <span className="whitespace-nowrap tabular-nums shrink-0">
                          <strong className="text-[#0F1111]">{r.count}</strong>{' '}
                          <span className="text-[#565959]">({r.sharePct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#EEF1F3] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#067D62] rounded-full"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
