import { AlertCircle, AlertTriangle, CheckCircle2, Copy, History, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { CopyGuardRecord } from '../types';

export interface DuplicateItem {
  key: string;
  orderId: string;
  asin: string;
  product?: string;
  record: CopyGuardRecord;
}

interface CopyGuardModalProps {
  open: boolean;
  duplicates: DuplicateItem[];
  newCount: number;
  offlineMode: boolean;
  onCopyNewOnly: () => void;
  onCopyAll: () => void;
  onCopyWithSelectedDuplicates: (selectedKeys: Set<string>) => void;
  onCancel: () => void;
}

function formatCopyTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CopyGuardModal({
  open,
  duplicates,
  newCount,
  offlineMode,
  onCopyNewOnly,
  onCopyAll,
  onCopyWithSelectedDuplicates,
  onCancel,
}: CopyGuardModalProps) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (open) setSelected(new Set());
  }, [open, duplicates]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  function toggleOne(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) =>
      prev.size === duplicates.length ? new Set() : new Set(duplicates.map((d) => d.key)),
    );
  }

  const allChecked = duplicates.length > 0 && selected.size === duplicates.length;
  const totalCount = newCount + duplicates.length;

  return (
    <div
      className="animate-backdrop-fade fixed inset-0 z-50 flex items-center justify-center bg-[#0D1218]/45 backdrop-blur-[4px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-guard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="animate-modal-pop w-full max-w-2xl glass-modal rounded-[24px] overflow-hidden flex flex-col max-h-[88vh] text-[#151C24] dark:text-[#F1F5F9]">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 sm:pt-6 pb-4 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#FFEEE0] dark:bg-[#4A2800] text-[#9A4E00] dark:text-[#FF9900] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="copy-guard-title"
                className="font-heading text-[18px] sm:text-[20px] font-bold tracking-tight text-[#151C24] dark:text-[#F1F5F9] leading-tight"
              >
                {t('Duplicate rows detected', 'بعض الصفوف اتنسخت قبل كده')}
              </h2>
              <p className="text-[13px] text-[#44474B] dark:text-[#B8C1CE] mt-1">
                {t(
                  'These rows were copied in the last 7 days. Check any duplicate rows you want to include again.',
                  'الصفوف دي اتنسخت خلال آخر 7 أيام. علّم على أي صف متكرر لو محتاج تنسخه تاني.',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('Close', 'اقفل')}
            className="spring-press w-9 h-9 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Pills Row */}
        <div className="px-5 sm:px-6 pb-3.5 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FDE68A] border border-[#F5B567]/60 dark:border-[#B45309] text-xs font-semibold">
                <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {t(
                    `${duplicates.length} duplicate rows`,
                    `${duplicates.length} صفوف مكررة`,
                  )}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E6F4EA] dark:bg-[#0F3D29] text-[#146C2E] dark:text-[#A7F3D0] border border-[#146C2E]/20 dark:border-[#A7F3D0]/20 text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {t(
                    `${newCount} new rows ready to copy`,
                    `${newCount} صفوف جديدة جاهزة للنسخ`,
                  )}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs text-[#44474B] dark:text-[#B8C1CE]">
              <button
                type="button"
                onClick={toggleAll}
                className="font-semibold text-[#151C24] dark:text-[#F1F5F9] underline hover:opacity-80"
              >
                {allChecked
                  ? t('Unselect all', 'إلغاء التحديد')
                  : t('Select all', 'تحديد الكل')}
              </button>
              <span className="tabular-nums">
                {t(`${totalCount} total rows`, `${totalCount} إجمالي الصفوف`)}
              </span>
            </div>
          </div>

          {offlineMode && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#FFDAD6] dark:bg-[#5C1414] border border-[#BA1A1A]/30 dark:border-[#FECACA]/25 text-xs font-semibold text-[#7F1111] dark:text-[#FECACA] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {t(
                  'Offline / signed out: checked this browser only. Teammates’ copies were NOT checked.',
                  'أوفلاين أو مش مسجل دخول: الفحص ده على جهازك بس ومقدرناش نراجع نسخ زمايلك.',
                )}
              </span>
            </div>
          )}
        </div>

        {/* Duplicate Rows Checklist — SOLID rounded card inside glass modal (never glass on glass) */}
        <div className="px-5 sm:px-6 overflow-y-auto flex-1 min-h-0">
          <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] overflow-hidden divide-y divide-[#E2E6EC] dark:divide-[#263140]">
            {duplicates.map((item) => {
              const checked = selected.has(item.key);
              const who =
                item.record.copiedByName ||
                item.record.copiedByEmail ||
                t('Local browser', 'هذا الجهاز');
              return (
                <div
                  key={item.key}
                  role="checkbox"
                  aria-checked={checked}
                  tabIndex={0}
                  onClick={() => toggleOne(item.key)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      toggleOne(item.key);
                    }
                  }}
                  className={`px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#FFEEE0]/75 dark:bg-[#4A2800]/55'
                      : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOne(item.key)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`${item.orderId} ${item.asin}`}
                      className="mt-0.5 w-4 h-4 rounded accent-[#FF9900] shrink-0"
                    />
                    <div className="min-w-0">
                      <div
                        className="font-mono text-xs sm:text-[13px] font-medium text-[#151C24] dark:text-[#F1F5F9] flex flex-wrap items-center gap-x-2 gap-y-0.5"
                        dir="ltr"
                      >
                        <span className="font-semibold">{item.orderId}</span>
                        <span className="text-[#44474B] dark:text-[#B8C1CE]" aria-hidden="true">
                          ·
                        </span>
                        <span>{item.asin}</span>
                      </div>
                      {item.product && (
                        <div className="text-xs text-[#44474B] dark:text-[#B8C1CE] truncate max-w-[360px] mt-0.5">
                          {item.product}
                        </div>
                      )}
                    </div>
                  </div>

                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FDE68A] border border-[#F5B567]/50 dark:border-[#B45309]/60 text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0">
                    {t(
                      `Copied by ${who} · ${formatCopyTime(item.record.copiedAtMs)}`,
                      `اتنسخ بواسطة ${who} · ${formatCopyTime(item.record.copiedAtMs)}`,
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actions Footer */}
        <div className="px-5 sm:px-6 py-4 sm:py-5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="spring-press h-9 px-4 text-[13px] font-medium bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full"
          >
            {t('Cancel', 'إلغاء')}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {selected.size > 0 && (
              <button
                type="button"
                onClick={() => onCopyWithSelectedDuplicates(selected)}
                className="spring-press h-9 px-4 text-[13px] font-semibold bg-white dark:bg-[#1A222C] border border-[#FF9900] text-[#7A3E00] dark:text-[#FFEDD5] hover:bg-[#FFEEE0] dark:hover:bg-[#4A2800] rounded-full inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {t(
                    `Copy selected (${newCount + selected.size})`,
                    `نسخ المحدد (${newCount + selected.size})`,
                  )}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onCopyAll}
              className="spring-press h-9 px-4 text-[13px] font-semibold bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full"
            >
              {t(`Copy all (${totalCount})`, `نسخ الكل (${totalCount})`)}
            </button>
            <button
              type="button"
              disabled={newCount === 0}
              onClick={onCopyNewOnly}
              className="spring-press h-9 px-5 text-[13px] font-semibold bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] rounded-full inline-flex items-center gap-1.5 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(`Copy new only (${newCount})`, `نسخ الجديد فقط (${newCount})`)}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
