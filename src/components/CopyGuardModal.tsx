import { AlertTriangle, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { CopyGuardRecord } from '../types';

export interface DuplicateItem {
  key: string;
  orderId: string;
  asin: string;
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-guard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-2xl bg-white border border-[#D7DDE2] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#F7F8FA] border-b border-[#D7DDE2] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#E47911] shrink-0" aria-hidden="true" />
            <h2 id="copy-guard-title" className="text-[15px] font-semibold text-[#0F1111]">
              {t('Previously copied rows found', 'في صفوف اتنسخت قبل كده')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('Close', 'اقفل')}
            className="p-1 text-[#565959] hover:text-[#0F1111] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Banner */}
        <div className="px-5 py-3 bg-[#FFF8EB] border-b border-[#F0D194] text-xs text-[#7A4F01] space-y-1 shrink-0">
          <div>
            {t(
              `${duplicates.length} duplicate(s) copied in the last 7 days · ${newCount} new row(s).`,
              `لقينا ${duplicates.length} صف مكرر اتنسخ خلال آخر 7 أيام · و ${newCount} صف جديد.`,
            )}
          </div>
          {offlineMode && (
            <div className="font-medium text-[#B12704]">
              {t(
                'Offline / signed out: checked this browser only. Teammates’ copies were NOT checked.',
                'أوفلاين أو مش مسجل دخول: الفحص ده على جهازك بس ومقدرناش نراجع نسخ زمايلك.',
              )}
            </div>
          )}
        </div>

        {/* Duplicate Rows Checklist */}
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#FAFAFB] border-b border-[#D7DDE2] text-[#565959] sticky top-0 z-10">
                <th className="px-3 py-2.5 text-start w-10">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    onChange={toggleAll}
                    aria-label={t('Select all duplicates', 'اختار كل المكرر')}
                    className="w-3.5 h-3.5 accent-[#FF9900]"
                  />
                </th>
                <th className="px-3 py-2.5 text-start whitespace-nowrap">Order ID</th>
                <th className="px-3 py-2.5 text-start whitespace-nowrap">ASIN</th>
                <th className="px-3 py-2.5 text-start whitespace-nowrap">
                  {t('Copied by', 'مين نسخه')}
                </th>
                <th className="px-3 py-2.5 text-start whitespace-nowrap">
                  {t('When', 'امتى')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF2F4]">
              {duplicates.map((item) => {
                const checked = selected.has(item.key);
                return (
                  <tr
                    key={item.key}
                    onClick={() => toggleOne(item.key)}
                    className={`cursor-pointer transition-colors ${
                      checked ? 'bg-[#FFF8EB]' : 'hover:bg-[#F7F9FB]'
                    }`}
                  >
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(item.key)}
                        className="w-3.5 h-3.5 accent-[#FF9900]"
                      />
                    </td>
                    <td className="px-3 py-2 font-mono whitespace-nowrap text-[#0F1111]" dir="ltr">
                      {item.orderId}
                    </td>
                    <td className="px-3 py-2 font-mono whitespace-nowrap text-[#0F1111]" dir="ltr">
                      {item.asin}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-[#0F1111]">
                      {item.record.copiedByName || item.record.copiedByEmail || t('Local browser', 'هذا الجهاز')}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-[#565959] tabular-nums" dir="ltr">
                      {formatCopyTime(item.record.copiedAtMs)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Actions Footer */}
        <div className="px-5 py-3 bg-[#F7F8FA] border-t border-[#D7DDE2] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs bg-white border border-[#D7DDE2] hover:bg-[#F0F2F2] text-[#0F1111] rounded-md"
          >
            {t('Cancel', 'إلغاء')}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {selected.size > 0 && (
              <button
                type="button"
                onClick={() => onCopyWithSelectedDuplicates(selected)}
                className="h-8 px-3 text-xs font-medium bg-white border border-[#FF9900] text-[#0F1111] hover:bg-[#FFF4E0] rounded-md inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {t(
                    `Copy new + ${selected.size} selected`,
                    `انسخ الجديد + ${selected.size} اخترتهم`,
                  )}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onCopyAll}
              className="h-8 px-3 text-xs font-medium bg-white border border-[#D7DDE2] hover:bg-[#F0F2F2] text-[#0F1111] rounded-md"
            >
              {t(`Copy all (${newCount + duplicates.length})`, `انسخ الكل (${newCount + duplicates.length})`)}
            </button>
            <button
              type="button"
              disabled={newCount === 0}
              onClick={onCopyNewOnly}
              className="h-8 px-3.5 text-xs font-semibold bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] rounded-md inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(`Copy new only (${newCount})`, `انسخ الجديد بس (${newCount})`)}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
