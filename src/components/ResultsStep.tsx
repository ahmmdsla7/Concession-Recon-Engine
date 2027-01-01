import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { READY_BUILDER_HEADERS, READY_VALIDATION_HEADERS } from '../constants';
import { useI18n } from '../i18n';
import { extractOutboundDateOnly } from '../lib/dateUtils';
import {
  builderToMatrix,
  copyTextToClipboard,
  downloadCombinedWorkbook,
  downloadTabCsv,
  downloadTabXlsx,
  matrixToTsv,
  validationToMatrix,
} from '../lib/exporter';
import type { OutputTab, ReconOutput } from '../types';

interface ResultsStepProps {
  branch: string;
  output: ReconOutput | null;
  hasRawConcession: boolean;
  copyWithHeaders: boolean;
  missingOnly: boolean;
  busy: boolean;
  progress: { percent: number; message: string } | null;
  onChangeCopyWithHeaders: (val: boolean) => void;
  onChangeMissingOnly: (val: boolean) => void;
  onRunRecon: () => void;
  onGoImport: () => void;
}

const PAGE_SIZE_OPTIONS = [50, 100, 250] as const;

export function ResultsStep({
  branch,
  output,
  hasRawConcession,
  copyWithHeaders,
  missingOnly,
  busy,
  progress,
  onChangeCopyWithHeaders,
  onChangeMissingOnly,
  onRunRecon,
  onGoImport,
}: ResultsStepProps) {
  const { t, isRtl } = useI18n();
  const [activeTab, setActiveTab] = useState<OutputTab>('builder');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(100);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab, missingOnly, query, pageSize, output]);

  const filteredValidation = useMemo(() => {
    if (!output) return [];
    const q = query.trim().toLowerCase();
    return output.validation.filter((r) => {
      if (missingOnly && r.matched) return false;
      if (!q) return true;
      return (
        r.orderId.toLowerCase().includes(q) ||
        r.asin.toLowerCase().includes(q) ||
        r.product.toLowerCase().includes(q) ||
        r.concessionReason.toLowerCase().includes(q) ||
        r.picker.toLowerCase().includes(q)
      );
    });
  }, [output, missingOnly, query]);

  const filteredBuilder = useMemo(() => {
    if (!output) return [];
    const q = query.trim().toLowerCase();
    return output.builder.filter((r) => {
      if (missingOnly && r.matched) return false;
      if (!q) return true;
      return (
        r.orderId.toLowerCase().includes(q) ||
        r.asin.toLowerCase().includes(q) ||
        r.product.toLowerCase().includes(q) ||
        r.picker.toLowerCase().includes(q) ||
        r.pickLocation.toLowerCase().includes(q)
      );
    });
  }, [output, missingOnly, query]);

  const totalFiltered =
    activeTab === 'validation' ? filteredValidation.length : filteredBuilder.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;

  const pageValidation = filteredValidation.slice(startIdx, startIdx + pageSize);
  const pageBuilder = filteredBuilder.slice(startIdx, startIdx + pageSize);

  async function handleCopyTsv() {
    if (!output) return;
    const matrix =
      activeTab === 'validation'
        ? validationToMatrix(filteredValidation, copyWithHeaders)
        : builderToMatrix(filteredBuilder, copyWithHeaders);
    const tsv = matrixToTsv(matrix);
    const ok = await copyTextToClipboard(tsv);
    const rowCount =
      activeTab === 'validation' ? filteredValidation.length : filteredBuilder.length;
    setCopyFeedback(
      ok
        ? t(
            `Copied ${rowCount.toLocaleString('en-US')} rows (TSV)`,
            `تم نسخ ${rowCount.toLocaleString('en-US')} صف (TSV)`,
          )
        : t('Clipboard copy failed', 'تعذر النسخ إلى الحافظة'),
    );
    setTimeout(() => setCopyFeedback(null), 2600);
  }

  function handleDownloadCsv() {
    if (!output) return;
    downloadTabCsv(activeTab, branch, filteredValidation, filteredBuilder);
  }

  function handleDownloadXlsx() {
    if (!output) return;
    downloadTabXlsx(activeTab, branch, filteredValidation, filteredBuilder);
  }

  function handleDownloadCombined() {
    if (!output) return;
    downloadCombinedWorkbook(output, branch);
  }

  const daysLabel =
    output?.summary.selectedDaysLabel === 'ALL'
      ? t('All days (ALL)', 'جميع الأيام (ALL)')
      : output?.summary.selectedDaysLabel === 'NONE'
        ? t('No days selected', 'لم يتم اختيار أيام')
        : output?.summary.selectedDaysLabel ?? '';

  return (
    <div className="space-y-5">
      {/* Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F1111]">
            {t('3. Results, Copy & Export —', '3. النتائج والنسخ والتصدير —')}{' '}
            <span className="font-mono" dir="ltr">
              {branch}
            </span>
          </h1>
          <p className="text-sm text-[#565959] mt-0.5">
            {t('One-click TSV copy', 'تصدير مباشر بصيغة TSV')} (
            <span className="font-mono text-[#0F1111]" dir="ltr">
              Date: MMM dd, yyyy
            </span>
            {' · '}
            <span className="font-mono text-[#0F1111]" dir="ltr">
              Outbound: MMMM dd, yyyy
            </span>
            {' · '}
            <span className="font-mono text-[#0F1111]" dir="ltr">
              Pick Timestamp: HH:MM:SS
            </span>
            ) {t('or download CSV / XLSX.', 'أو ملفات CSV / XLSX.')}
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !hasRawConcession}
          onClick={onRunRecon}
          className="h-9 px-4 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] disabled:opacity-50 text-[#0F1111] text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{t('Re-run Reconciliation', 'إعادة تشغيل المطابقة')}</span>
        </button>
      </div>

      {/* Running Progress */}
      {progress && (
        <div
          className="bg-white border border-[#D5D9D9] rounded-md p-4 space-y-1.5"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center justify-between text-xs text-[#0F1111]">
            <span>{progress.message}</span>
            <span className="font-mono tabular-nums" dir="ltr">
              {progress.percent}%
            </span>
          </div>
          <progress
            value={progress.percent}
            max={100}
            className="w-full h-2 block overflow-hidden rounded [&::-webkit-progress-bar]:bg-[#EAEDED] [&::-webkit-progress-value]:bg-[#FF9900] [&::-moz-progress-bar]:bg-[#FF9900]"
          />
        </div>
      )}

      {/* Empty State */}
      {!output ? (
        <section className="bg-white border border-[#D5D9D9] rounded-md px-6 py-16 text-center space-y-3">
          <h2 className="text-base font-semibold text-[#0F1111]">
            {t('No reconciliation results yet', 'لا توجد نتائج مطابقة بعد')}
          </h2>
          <p className="text-sm text-[#565959] max-w-md mx-auto">
            {hasRawConcession
              ? t(
                  'Run reconciliation to generate Ready_Validation and Ready_Builder tables using your active settings.',
                  'اضغط على تشغيل المطابقة لتوليد جدولي Ready_Validation و Ready_Builder وفق الإعدادات المحددة.',
                )
              : t(
                  'Start by importing Concession and Outbound files in Step 1.',
                  'ابدأ باستيراد ملفات Concession و Outbound في الخطوة الأولى.',
                )}
          </p>
          <div className="pt-2">
            {hasRawConcession ? (
              <button
                type="button"
                disabled={busy}
                onClick={onRunRecon}
                className="h-10 px-5 rounded bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                {t('Run Reconciliation', 'تشغيل المطابقة الآن')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoImport}
                className="h-10 px-5 rounded bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                {t('Go to Import Files', 'الانتقال إلى استيراد الملفات')}
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Summary Strip */}
          <section className="bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x rtl:divide-x-reverse divide-[#D5D9D9]">
              <div className="px-5 py-4">
                <div className="text-xs text-[#565959]">
                  {t('Total Unique Orders', 'إجمالي الطلبات الفريدة')}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F1111]" dir="ltr">
                  {output.summary.totalUniqueOrders.toLocaleString('en-US')}
                </div>
              </div>
              <div className="px-5 py-4">
                <div className="text-xs text-[#565959]">
                  {t('Matched Outbound', 'مطابق مع Outbound')}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#067D62]" dir="ltr">
                  {output.summary.matchedOutbound.toLocaleString('en-US')}
                </div>
              </div>
              <div className="px-5 py-4">
                <div className="text-xs text-[#565959]">
                  {t('Missing Outbound', 'مفقود في Outbound')}
                </div>
                <div
                  className={`mt-1 text-2xl font-bold tabular-nums ${
                    output.summary.missingOutbound > 0 ? 'text-[#B12704]' : 'text-[#0F1111]'
                  }`}
                  dir="ltr"
                >
                  {output.summary.missingOutbound.toLocaleString('en-US')}
                </div>
              </div>
              <div className="px-5 py-4">
                <div className="text-xs text-[#565959]">{t('Match Rate', 'نسبة المطابقة')}</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F1111]" dir="ltr">
                  {output.summary.totalUniqueOrders > 0
                    ? `${(
                        (output.summary.matchedOutbound / output.summary.totalUniqueOrders) *
                        100
                      ).toFixed(1)}%`
                    : '0.0%'}
                </div>
              </div>
            </div>

            <div className="px-5 py-2.5 bg-[#F7F8F8] border-t border-[#D5D9D9] text-xs text-[#565959] flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                {t('Days:', 'الأيام:')}{' '}
                <span className="text-[#0F1111]" dir="ltr">
                  {daysLabel}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('Deduped', 'مكرر')} <span className="font-mono">Order ID</span>:{' '}
                <span className="text-[#0F1111] tabular-nums">{output.summary.dedupedOrders}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('Excluded by reason:', 'مستبعد بالسبب:')}{' '}
                <span className="text-[#0F1111] tabular-nums">
                  {output.summary.filteredOutReasons}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('Excluded by day:', 'مستبعد بالتاريخ:')}{' '}
                <span className="text-[#0F1111] tabular-nums">
                  {output.summary.filteredOutDays}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('Missing key:', 'ناقص المفتاح:')}{' '}
                <span className="text-[#0F1111] tabular-nums">
                  {output.summary.skippedMissingKey}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums" dir="ltr">
                {output.summary.durationMs} ms
              </span>
            </div>
          </section>

          {/* Table & Export Workspace */}
          <section className="bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
            {/* Toolbar Row 1 */}
            <div className="px-4 py-3 border-b border-[#D5D9D9] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex items-center p-0.5 bg-[#EAEDED] rounded text-xs sm:text-sm">
                  <button
                    type="button"
                    onClick={() => setActiveTab('validation')}
                    className={`px-3 py-1.5 rounded font-mono transition-colors whitespace-nowrap ${
                      activeTab === 'validation'
                        ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                        : 'text-[#565959] hover:text-[#0F1111]'
                    }`}
                  >
                    Ready_Validation
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('builder')}
                    className={`px-3 py-1.5 rounded font-mono transition-colors whitespace-nowrap ${
                      activeTab === 'builder'
                        ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                        : 'text-[#565959] hover:text-[#0F1111]'
                    }`}
                  >
                    Ready_Builder
                  </button>
                </div>

                <div className="inline-flex items-center p-0.5 bg-[#EAEDED] rounded text-xs">
                  <button
                    type="button"
                    onClick={() => onChangeMissingOnly(false)}
                    className={`px-2.5 py-1.5 rounded transition-colors whitespace-nowrap ${
                      !missingOnly
                        ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                        : 'text-[#565959] hover:text-[#0F1111]'
                    }`}
                  >
                    {t('All', 'الكل')} ({output.summary.totalUniqueOrders})
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeMissingOnly(true)}
                    className={`px-2.5 py-1.5 rounded transition-colors whitespace-nowrap ${
                      missingOnly
                        ? 'bg-white text-[#B12704] font-semibold shadow-2xs'
                        : 'text-[#565959] hover:text-[#0F1111]'
                    }`}
                  >
                    {t('Missing only', 'المفقود فقط')} ({output.summary.missingOutbound})
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-[#565959] cursor-pointer select-none px-1">
                  <input
                    type="checkbox"
                    checked={copyWithHeaders}
                    onChange={(e) => onChangeCopyWithHeaders(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#232F3E]"
                  />
                  <span>{t('Include headers', 'مع العناوين')}</span>
                </label>

                <button
                  type="button"
                  disabled={totalFiltered === 0}
                  onClick={handleCopyTsv}
                  className="h-9 px-4 rounded bg-[#FF9900] hover:bg-[#E47911] disabled:bg-[#D5D9D9] disabled:text-[#565959] text-[#0F1111] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  {copyFeedback ? (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>{copyFeedback}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" aria-hidden="true" />
                      <span>{t('Copy TSV', 'نسخ TSV')}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={totalFiltered === 0}
                  onClick={handleDownloadCsv}
                  className="h-9 px-3 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] disabled:opacity-50 text-[#0F1111] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="font-mono">CSV</span>
                </button>

                <button
                  type="button"
                  disabled={totalFiltered === 0}
                  onClick={handleDownloadXlsx}
                  className="h-9 px-3 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] disabled:opacity-50 text-[#0F1111] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="font-mono">XLSX</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCombined}
                  className="h-9 px-3 rounded bg-[#232F3E] hover:bg-[#37475A] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Both Sheets', 'الجدولان معاً')}</span>
                </button>
              </div>
            </div>

            {/* Toolbar Row 2 */}
            <div className="px-4 py-2.5 bg-[#F7F8F8] border-b border-[#D5D9D9] flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:w-80">
                <Search
                  className="w-4 h-4 text-[#565959] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t(
                    'Search Order ID, ASIN, Product, Picker...',
                    'بحث بـ Order ID، ASIN، Product، Picker...',
                  )}
                  className="w-full h-8 ps-9 pe-3 text-xs bg-white border border-[#888C8C] rounded text-[#0F1111] placeholder:text-[#767676]"
                />
              </div>

              <div className="text-xs text-[#565959] tabular-nums">
                {t('Showing', 'عرض')}{' '}
                <strong className="text-[#0F1111]">
                  {totalFiltered === 0 ? 0 : startIdx + 1}–
                  {Math.min(startIdx + pageSize, totalFiltered)}
                </strong>{' '}
                {t('of', 'من')}{' '}
                <strong className="text-[#0F1111]">{totalFiltered.toLocaleString('en-US')}</strong>{' '}
                {t('rows', 'صف')}
              </div>
            </div>

            {/* Data Grid */}
            <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
              {activeTab === 'validation' ? (
                <table className="w-full text-[13px] border-collapse">
                  <thead className="sticky top-0 bg-[#F0F2F2] text-[#0F1111] border-b border-[#D5D9D9] z-10">
                    <tr>
                      <th className="px-3 py-2.5 text-center text-xs font-semibold text-[#565959] w-12">
                        #
                      </th>
                      {READY_VALIDATION_HEADERS.map((h) => (
                        <th
                          key={h}
                          className={`px-3 py-2.5 text-xs font-semibold whitespace-nowrap ${
                            h === 'Product' ? 'text-start' : 'ltr-cell'
                          }`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAEDED]">
                    {pageValidation.map((row, idx) => (
                      <tr
                        key={`${row.orderId}-${idx}`}
                        className={
                          row.matched ? 'hover:bg-[#F7F8F8]' : 'bg-[#FFF5F5] hover:bg-[#FDECEC]'
                        }
                      >
                        <td className="px-3 py-2 text-center text-xs text-[#565959] tabular-nums">
                          {startIdx + idx + 1}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums ltr-cell whitespace-nowrap">
                          {row.date}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums ltr-cell whitespace-nowrap">
                          {row.orderId}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs ltr-cell whitespace-nowrap">
                          {row.asin}
                        </td>
                        <td className="px-3 py-2 max-w-sm truncate" title={row.product}>
                          {row.product}
                        </td>
                        <td className="px-3 py-2 text-xs ltr-cell whitespace-nowrap">
                          {row.concessionReason}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs ltr-cell whitespace-nowrap">
                          {row.picker || '—'}
                        </td>
                      </tr>
                    ))}
                    {pageValidation.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#565959]">
                          {t(
                            'No rows match your current filters.',
                            'لا توجد صفوف مطابقة لمعايير التصفية الحالية.',
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-[13px] border-collapse">
                  <thead className="sticky top-0 bg-[#F0F2F2] text-[#0F1111] border-b border-[#D5D9D9] z-10">
                    <tr>
                      <th className="px-3 py-2.5 text-center text-xs font-semibold text-[#565959] w-12">
                        #
                      </th>
                      {READY_BUILDER_HEADERS.map((h) => (
                        <th
                          key={h}
                          className={`px-3 py-2.5 text-xs font-semibold whitespace-nowrap ${
                            h === 'Product' ? 'text-start' : 'ltr-cell'
                          }`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAEDED]">
                    {pageBuilder.map((row, idx) => (
                      <tr
                        key={`${row.orderId}-${idx}`}
                        className={
                          row.matched ? 'hover:bg-[#F7F8F8]' : 'bg-[#FFF5F5] hover:bg-[#FDECEC]'
                        }
                      >
                        <td className="px-3 py-2 text-center text-xs text-[#565959] tabular-nums">
                          {startIdx + idx + 1}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums ltr-cell whitespace-nowrap">
                          {row.date}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums ltr-cell whitespace-nowrap">
                          {row.orderId}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs ltr-cell whitespace-nowrap">
                          {row.asin}
                        </td>
                        <td className="px-3 py-2 max-w-xs truncate" title={row.product}>
                          {row.product}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs ltr-cell whitespace-nowrap">
                          {row.picker || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums ltr-cell whitespace-nowrap">
                          {row.outbound ? (
                            extractOutboundDateOnly(row.outbound)
                          ) : (
                            <span className="text-[#B12704] font-sans font-medium">
                              {t('Missing', 'مفقود')}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs font-semibold tabular-nums ltr-cell whitespace-nowrap text-[#0F1111]">
                          {row.pickTimestamp || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs ltr-cell whitespace-nowrap">
                          {row.pickLocation || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums ltr-cell whitespace-nowrap">
                          {row.quantity || '—'}
                        </td>
                      </tr>
                    ))}
                    {pageBuilder.length === 0 && (
                      <tr>
                        <td colSpan={10} className="px-4 py-10 text-center text-sm text-[#565959]">
                          {t(
                            'No rows match your current filters.',
                            'لا توجد صفوف مطابقة لمعايير التصفية الحالية.',
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>

            {/* Pagination Footer */}
            {totalFiltered > 0 && (
              <div className="px-4 py-2.5 bg-[#F7F8F8] border-t border-[#D5D9D9] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-[#565959]">
                  <label htmlFor="page-size-select">{t('Rows per page:', 'عدد الصفوف:')}</label>
                  <select
                    id="page-size-select"
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="h-7 px-2 bg-white border border-[#D5D9D9] rounded text-[#0F1111] tabular-nums"
                  >
                    {PAGE_SIZE_OPTIONS.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label={t('Previous page', 'الصفحة السابقة')}
                    className="h-7 px-2 rounded bg-white border border-[#D5D9D9] hover:bg-[#EAEDED] disabled:opacity-40 inline-flex items-center"
                  >
                    {isRtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  </button>
                  <span className="tabular-nums text-[#0F1111]">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    aria-label={t('Next page', 'الصفحة التالية')}
                    className="h-7 px-2 rounded bg-white border border-[#D5D9D9] hover:bg-[#EAEDED] disabled:opacity-40 inline-flex items-center"
                  >
                    {isRtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
