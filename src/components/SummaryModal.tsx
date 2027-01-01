import { CheckCircle2, X } from 'lucide-react';
import { useEffect } from 'react';
import type { ReconSummary } from '../types';

interface SummaryModalProps {
  summary: ReconSummary | null;
  onClose: () => void;
  onViewMissingOnly: () => void;
}

export function SummaryModal({ summary, onClose, onViewMissingOnly }: SummaryModalProps) {
  useEffect(() => {
    if (!summary) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [summary, onClose]);

  if (!summary) return null;

  const rate =
    summary.totalUniqueOrders > 0
      ? ((summary.matchedOutbound / summary.totalUniqueOrders) * 100).toFixed(1)
      : '0.0';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-[#D5D9D9] rounded-md shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#131921] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#FF9900]" aria-hidden="true" />
            <h2 id="summary-modal-title" className="text-[15px] font-semibold">
              اكتملت المطابقة اليومية —{' '}
              <span className="font-mono text-[#FEBD69]" dir="ltr">
                {summary.branch}
              </span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1 text-white/75 hover:text-white rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-3 border border-[#D5D9D9] rounded-md divide-x divide-x-reverse divide-[#D5D9D9] text-center">
            <div className="p-3.5">
              <div className="text-xs text-[#565959]">الطلبات الفريدة</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F1111]" dir="ltr">
                {summary.totalUniqueOrders.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-[#565959] font-mono">Total Unique</div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-[#565959]">مطابق Outbound</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#067D62]" dir="ltr">
                {summary.matchedOutbound.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-[#067D62] tabular-nums" dir="ltr">
                {rate}%
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-[#565959]">مفقود Outbound</div>
              <div
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  summary.missingOutbound > 0 ? 'text-[#B12704]' : 'text-[#0F1111]'
                }`}
                dir="ltr"
              >
                {summary.missingOutbound.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-[#565959] font-mono">Missing</div>
            </div>
          </div>

          <div className="text-xs text-[#565959] space-y-1 border-t border-[#EAEDED] pt-3">
            <div>
              الأيام المشمولة:{' '}
              <span className="text-[#0F1111] font-medium" dir="ltr">
                {summary.selectedDaysLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                مكرر <span className="font-mono">Order ID</span>:{' '}
                <strong className="text-[#0F1111] tabular-nums">{summary.dedupedOrders}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                مستبعد بالسبب:{' '}
                <strong className="text-[#0F1111] tabular-nums">
                  {summary.filteredOutReasons}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                مستبعد بالتاريخ:{' '}
                <strong className="text-[#0F1111] tabular-nums">{summary.filteredOutDays}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                ناقص المفتاح:{' '}
                <strong className="text-[#0F1111] tabular-nums">{summary.skippedMissingKey}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums" dir="ltr">
                {summary.durationMs} ms
              </span>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#F7F8F8] border-t border-[#D5D9D9] flex items-center justify-end gap-2">
          {summary.missingOutbound > 0 && (
            <button
              type="button"
              onClick={onViewMissingOnly}
              className="h-9 px-4 text-sm bg-white border border-[#D5D9D9] hover:bg-[#FFF5F5] text-[#B12704] font-medium rounded transition-colors"
            >
              عرض المفقود فقط ({summary.missingOutbound})
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 text-sm font-semibold bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] rounded transition-colors"
          >
            عرض الجداول
          </button>
        </div>
      </div>
    </div>
  );
}
