import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Search,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { READY_BUILDER_HEADERS, READY_VALIDATION_HEADERS } from '../constants';
import { useI18n } from '../i18n';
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
import type { OutputTab, ReconOutput } from '../types';

interface ResultsStepProps {
  branch: string;
  output: ReconOutput | null;
  copyWithHeaders: boolean;
  missingOnly: boolean;
  onChangeMissingOnly: (val: boolean) => void;
}

const PAGE_SIZE = 100;

export function ResultsStep({
  branch,
  output,
  copyWithHeaders,
  missingOnly,
  onChangeMissingOnly,
}: ResultsStepProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<OutputTab>('builder');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab, query, missingOnly, output]);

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

  const filteredValidation = useMemo(() => {
    if (!output) return [];
    const q = query.trim().toLowerCase();
    return output.validation.filter((row) => {
      if (missingOnly && row.matched) return false;
      if (!q) return true;
      return (
        row.orderId.toLowerCase().includes(q) ||
        row.asin.toLowerCase().includes(q) ||
        row.product.toLowerCase().includes(q) ||
        row.picker.toLowerCase().includes(q) ||
        row.concessionReason.toLowerCase().includes(q)
      );
    });
  }, [output, query, missingOnly]);

  const filteredBuilder = useMemo(() => {
    if (!output) return [];
    const q = query.trim().toLowerCase();
    return output.builder.filter((row) => {
      if (missingOnly && row.matched) return false;
      if (!q) return true;
      return (
        row.orderId.toLowerCase().includes(q) ||
        row.asin.toLowerCase().includes(q) ||
        row.product.toLowerCase().includes(q) ||
        row.picker.toLowerCase().includes(q) ||
        row.pickLocation.toLowerCase().includes(q)
      );
    });
  }, [output, query, missingOnly]);

  const activeCount =
    activeTab === 'validation' ? filteredValidation.length : filteredBuilder.length;
  const totalPages = Math.max(1, Math.ceil(activeCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;

  const pageValidation = filteredValidation.slice(startIdx, startIdx + PAGE_SIZE);
  const pageBuilder = filteredBuilder.slice(startIdx, startIdx + PAGE_SIZE);

  async function handleCopyTsv() {
    if (!output) return;
    const matrix =
      activeTab === 'validation'
        ? validationToMatrix(filteredValidation, copyWithHeaders)
        : builderToMatrix(filteredBuilder, copyWithHeaders);
    const ok = await copyTextToClipboard(matrixToTsv(matrix));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  if (!output) {
    return (
      <section className="bg-white border border-[#D5D9D9] rounded-md px-6 py-14 text-center">
        <p className="text-sm text-[#565959]">
          {t(
            'Upload Concession and Outbound files above, then click Run to generate Ready_Builder and Ready_Validation.',
            'ارفع ملفات Concession و Outbound بالأعلى ثم اضغط تشغيل لإخراج جدولي Ready_Builder و Ready_Validation.',
          )}
        </p>
      </section>
    );
  }

  const { summary } = output;

  return (
    <section className="bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
      {/* Compact Toolbar */}
      <div className="px-4 py-3 border-b border-[#EAEDED] flex flex-wrap items-center justify-between gap-3">
        {/* Left: Output Switch + Inline Stats */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div
            className="inline-flex rounded border border-[#D5D9D9] bg-[#F7F8F8] p-0.5 shrink-0"
            role="tablist"
            aria-label={t('Output table', 'الجدول الناتج')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'builder'}
              onClick={() => setActiveTab('builder')}
              className={`h-7 px-3 text-xs font-mono rounded-xs transition-colors whitespace-nowrap ${
                activeTab === 'builder'
                  ? 'bg-white text-[#0F1111] font-semibold shadow-2xs border border-[#D5D9D9]'
                  : 'text-[#565959] hover:text-[#0F1111] border border-transparent'
              }`}
            >
              Ready_Builder
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'validation'}
              onClick={() => setActiveTab('validation')}
              className={`h-7 px-3 text-xs font-mono rounded-xs transition-colors whitespace-nowrap ${
                activeTab === 'validation'
                  ? 'bg-white text-[#0F1111] font-semibold shadow-2xs border border-[#D5D9D9]'
                  : 'text-[#565959] hover:text-[#0F1111] border border-transparent'
              }`}
            >
              Ready_Validation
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
                  onClick={() => onChangeMissingOnly(!missingOnly)}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
                    missingOnly
                      ? 'bg-[#FFF5F5] text-[#B12704] font-semibold ring-1 ring-[#F5C2C7]'
                      : 'text-[#B12704] hover:bg-[#FFF5F5]'
                  }`}
                >
                  <strong className="tabular-nums">{summary.missingOutbound}</strong>
                  <span>{t('missing', 'مفقود')}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right: Search + Copy TSV + Export */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#565959] absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search Order ID, ASIN, Picker...', 'بحث...')}
              className="w-44 sm:w-52 h-8 ps-8 pe-2.5 text-xs bg-white border border-[#D5D9D9] rounded focus:outline-none focus:border-[#E47911]"
            />
          </div>

          <button
            type="button"
            disabled={activeCount === 0}
            onClick={handleCopyTsv}
            className="h-8 px-3.5 rounded bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                {t('Copied', 'تم النسخ')}
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                {t('Copy TSV', 'نسخ TSV')}
              </>
            )}
          </button>

          <div className="relative" ref={exportRef}>
            <button
              type="button"
              disabled={activeCount === 0}
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              className="h-8 px-2.5 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('Export', 'تصدير')}</span>
              <ChevronDown className="w-3 h-3 text-[#565959]" aria-hidden="true" />
            </button>

            {exportOpen && (
              <div className="absolute end-0 mt-1.5 w-44 bg-white border border-[#D5D9D9] rounded-md shadow-lg py-1 z-30 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    downloadTabCsv(activeTab, branch, filteredValidation, filteredBuilder);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start hover:bg-[#F7F8F8] text-[#0F1111]"
                >
                  {t('CSV (current tab)', 'CSV (الجدول الحالي)')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTabXlsx(activeTab, branch, filteredValidation, filteredBuilder);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start hover:bg-[#F7F8F8] text-[#0F1111]"
                >
                  {t('Excel (current tab)', 'Excel (الجدول الحالي)')}
                </button>
                <div className="my-1 border-t border-[#EAEDED]" />
                <button
                  type="button"
                  onClick={() => {
                    downloadCombinedWorkbook(output, branch);
                    setExportOpen(false);
                  }}
                  className="w-full px-3 py-2 text-start hover:bg-[#F7F8F8] text-[#0F1111] font-medium"
                >
                  {t('Both Sheets (.xlsx)', 'الجدولان معاً (.xlsx)')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        {activeTab === 'builder' ? (
          <table className="w-full text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-[#F7F8F8] border-b border-[#D5D9D9] text-[#565959] font-semibold">
                {READY_BUILDER_HEADERS.map((h) => (
                  <th
                    key={h}
                    className={`px-3 py-2.5 whitespace-nowrap ${
                      h === 'Quantity' ? 'text-end' : 'text-start'
                    }`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEDED]">
              {pageBuilder.map((row) => (
                <tr
                  key={`${row.orderId}-${row.asin}`}
                  className={row.matched ? 'hover:bg-[#FAFAFA]' : 'bg-[#FFF5F5] hover:bg-[#FFEFEF]'}
                >
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums text-[#0F1111]" dir="ltr">
                    {formatDisplayDate(row.shipIso) || row.date}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                    {row.orderId}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                    {row.asin}
                  </td>
                  <td className="px-3 py-2 max-w-[260px] truncate text-[#0F1111]" title={row.product}>
                    {row.product}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[#0F1111]" dir="ltr">
                    {row.picker || '—'}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums" dir="ltr">
                    {row.matched ? (
                      extractOutboundDateOnly(row.outbound)
                    ) : (
                      <span className="text-[#B12704] font-medium">{t('Missing', 'مفقود')}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono tabular-nums text-[#0F1111]" dir="ltr">
                    {row.pickTimestamp || '—'}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                    {row.pickLocation || '—'}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-end font-mono tabular-nums text-[#0F1111]" dir="ltr">
                    {row.quantity || '—'}
                  </td>
                </tr>
              ))}
              {pageBuilder.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-xs text-[#565959]">
                    {t('No matching rows.', 'لا توجد صفوف مطابقة.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs border-collapse min-w-[720px]">
            <thead>
              <tr className="bg-[#F7F8F8] border-b border-[#D5D9D9] text-[#565959] font-semibold">
                {READY_VALIDATION_HEADERS.map((h) => (
                  <th key={h} className="px-3 py-2.5 text-start whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEDED]">
              {pageValidation.map((row) => (
                <tr
                  key={`${row.orderId}-${row.asin}`}
                  className={row.matched ? 'hover:bg-[#FAFAFA]' : 'bg-[#FFF5F5] hover:bg-[#FFEFEF]'}
                >
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums text-[#0F1111]" dir="ltr">
                    {formatDisplayDate(row.shipIso) || row.date}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                    {row.orderId}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[#0F1111]" dir="ltr">
                    {row.asin}
                  </td>
                  <td className="px-3 py-2 max-w-[300px] truncate text-[#0F1111]" title={row.product}>
                    {row.product}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[#0F1111]" dir="ltr">
                    {row.concessionReason}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[#0F1111]" dir="ltr">
                    {row.picker || '—'}
                  </td>
                </tr>
              ))}
              {pageValidation.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#565959]">
                    {t('No matching rows.', 'لا توجد صفوف مطابقة.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination only when needed */}
      {totalPages > 1 && (
        <div className="px-4 py-2.5 border-t border-[#EAEDED] bg-[#FAFAFA] flex items-center justify-between text-xs text-[#565959]">
          <span className="tabular-nums">
            {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, activeCount)} / {activeCount}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={t('Previous page', 'الصفحة السابقة')}
              className="h-7 w-7 rounded bg-white border border-[#D5D9D9] inline-flex items-center justify-center hover:bg-[#F0F2F2] disabled:opacity-40"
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
              className="h-7 w-7 rounded bg-white border border-[#D5D9D9] inline-flex items-center justify-center hover:bg-[#F0F2F2] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
