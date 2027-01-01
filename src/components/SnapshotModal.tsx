import { Download, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { downloadSnapshotJson } from '../lib/exporter';
import { buildBranchSnapshot, parseAndValidateSnapshot } from '../lib/storage';
import type { BranchSnapshot, BranchState } from '../types';

interface SnapshotModalProps {
  open: boolean;
  branchState: BranchState;
  onClose: () => void;
  onImportSnapshot: (snapshot: BranchSnapshot, target: 'active' | 'snapshot-branch') => Promise<void>;
}

export function SnapshotModal({
  open,
  branchState,
  onClose,
  onImportSnapshot,
}: SnapshotModalProps) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BranchSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!open) {
      setPending(null);
      setError(null);
      return;
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const snap = parseAndValidateSnapshot(text);
      setPending(snap);
    } catch (err) {
      setPending(null);
      setError(
        err instanceof Error
          ? err.message
          : t('Could not read snapshot file.', 'تعذر قراءة ملف النسخة الاحتياطية.'),
      );
    }
  }

  async function commitImport(target: 'active' | 'snapshot-branch') {
    if (!pending) return;
    setImporting(true);
    setError(null);
    try {
      await onImportSnapshot(pending, target);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Snapshot import failed.', 'فشل استيراد النسخة الاحتياطية.'),
      );
    } finally {
      setImporting(false);
    }
  }

  function handleExport() {
    const snap = buildBranchSnapshot(branchState);
    downloadSnapshotJson(snap);
  }

  const sameBranch = pending?.branch === branchState.branch;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="snapshot-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-[#D5D9D9] rounded-md shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F0F2F2] border-b border-[#D5D9D9] flex items-center justify-between gap-3">
          <h2 id="snapshot-modal-title" className="text-[15px] font-semibold text-[#0F1111]">
            {t('JSON Backup & Branch Sharing', 'النسخة الاحتياطية ومشاركة الفروع (JSON)')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close', 'إغلاق')}
            className="p-1 text-[#565959] hover:text-[#0F1111] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 divide-y divide-[#EAEDED]">
          {/* Export */}
          <div className="pb-4 space-y-2.5">
            <div className="text-sm font-semibold text-[#0F1111]">
              {t('Export active branch', 'تصدير بيانات الفرع النشط')} (
              <span className="font-mono" dir="ltr">
                {branchState.branch}
              </span>
              )
            </div>
            <p className="text-xs text-[#565959]">
              {t(
                `Saves Control settings, Concession rows (${branchState.rawConcession.rows.length}), Outbound rows (${branchState.rawOutbound.rows.length}), and current Ready outputs to a JSON file for sharing across devices or branches.`,
                `يحفظ ملف JSON الإعدادات، ملفات Concession الخام (${branchState.rawConcession.rows.length})، ملفات Outbound الخام (${branchState.rawOutbound.rows.length})، والنتائج الحالية لمشاركتها مع جهاز أو فرع آخر.`,
              )}
            </p>
            <button
              type="button"
              onClick={handleExport}
              className="h-9 px-4 text-sm font-semibold bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] rounded inline-flex items-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              {t('Download JSON Snapshot', 'تنزيل نسخة JSON')}
            </button>
          </div>

          {/* Import */}
          <div className="pt-4 space-y-3">
            <div className="text-sm font-semibold text-[#0F1111]">
              {t('Import backup snapshot', 'استيراد نسخة احتياطية')}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            {!pending ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="h-9 px-4 text-sm bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] rounded inline-flex items-center gap-2 transition-colors"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                {t('Choose JSON File', 'اختيار ملف JSON')}
              </button>
            ) : (
              <div className="p-3.5 bg-[#F7F8F8] border border-[#D5D9D9] rounded space-y-3 text-xs">
                <div className="text-[#0F1111] space-y-1">
                  <div>
                    {t('Branch in file:', 'الفرع داخل الملف:')}{' '}
                    <strong className="font-mono" dir="ltr">
                      {pending.branch}
                    </strong>
                  </div>
                  <div className="flex flex-wrap gap-x-2 text-[#565959]">
                    <span>
                      Concession:{' '}
                      <strong className="text-[#0F1111] tabular-nums">
                        {pending.rawConcession.rows.length}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Outbound:{' '}
                      <strong className="text-[#0F1111] tabular-nums">
                        {pending.rawOutbound.rows.length}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t('Results:', 'نتائج:')}{' '}
                      <strong className="text-[#0F1111] tabular-nums">
                        {pending.output ? pending.output.summary.totalUniqueOrders : 0}
                      </strong>
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => commitImport('snapshot-branch')}
                    className="h-8 px-3 bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] font-semibold rounded transition-colors disabled:opacity-60"
                  >
                    {t('Import to', 'استيراد إلى الفرع')}{' '}
                    <span className="font-mono">{pending.branch}</span>
                  </button>
                  {!sameBranch && (
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => commitImport('active')}
                      className="h-8 px-3 bg-white border border-[#D5D9D9] hover:bg-[#F0F2F2] text-[#0F1111] rounded transition-colors disabled:opacity-60"
                    >
                      {t('Replace active', 'استبدال الفرع النشط')}{' '}
                      <span className="font-mono">{branchState.branch}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setPending(null)}
                    className="h-8 px-2.5 text-[#565959] hover:text-[#0F1111]"
                  >
                    {t('Cancel', 'إلغاء')}
                  </button>
                </div>
              </div>
            )}
            {error && <p className="text-xs text-[#B12704]">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
