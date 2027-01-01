import {
  AlertTriangle,
  ArrowLeft,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { extractLatestDays } from '../lib/parsers';
import type {
  ConcessionImportStats,
  OutboundImportStats,
  RawConcessionStore,
  RawOutboundStore,
} from '../types';

interface ImportStepProps {
  branch: string;
  daysPickerLimit: number;
  rawConcession: RawConcessionStore;
  rawOutbound: RawOutboundStore;
  warnings: string[];
  busy: boolean;
  progress: { percent: number; message: string } | null;
  onImportFiles: (files: FileList | File[]) => void;
  onLoadSampleData: () => void;
  onDownloadSamples: () => void;
  onProceed: () => void;
  onDismissWarnings: () => void;
}

function formatShortTime(iso: string): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ImportStep({
  branch,
  daysPickerLimit,
  rawConcession,
  rawOutbound,
  warnings,
  busy,
  progress,
  onImportFiles,
  onLoadSampleData,
  onDownloadSamples,
  onProceed,
  onDismissWarnings,
}: ImportStepProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [previewTab, setPreviewTab] = useState<'none' | 'concession' | 'outbound'>('none');

  const latestDays = extractLatestDays(rawConcession.rows, branch, daysPickerLimit);
  const lastConcessionLog = rawConcession.statsHistory[0];
  const lastOutboundLog = rawOutbound.statsHistory[0];
  const lastConcStats = lastConcessionLog?.stats as ConcessionImportStats | undefined;
  const lastOutStats = lastOutboundLog?.stats as OutboundImportStats | undefined;

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (busy) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-5">
      {/* Page Heading Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F1111]">
            1. استيراد ملفات{' '}
            <span className="font-mono" dir="ltr">
              {branch}
            </span>
          </h1>
          <p className="text-sm text-[#565959] mt-0.5">
            اسحب ملفات <span className="font-mono text-[#0F1111]">.xlsx</span> أو{' '}
            <span className="font-mono text-[#0F1111]">.xls</span> أو{' '}
            <span className="font-mono text-[#0F1111]">.csv</span> — أي ملف يحتوي اسمه على{' '}
            <span className="font-mono text-[#0F1111]">concession</span> يُصنّف تلقائياً كـ{' '}
            <span className="font-mono text-[#0F1111]">Concession</span>، وغير ذلك كـ{' '}
            <span className="font-mono text-[#0F1111]">Outbound</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || rawConcession.rows.length === 0}
          onClick={onProceed}
          className="h-10 px-5 rounded bg-[#FF9900] hover:bg-[#E47911] disabled:bg-[#D5D9D9] disabled:text-[#565959] text-[#0F1111] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          <span>المتابعة إلى الإعدادات</span>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Dropzone Container */}
      <section className="bg-white border border-[#D5D9D9] rounded-md p-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setDragging(false);
          }}
          onDrop={handleDrop}
          className={`rounded-md border border-dashed px-6 py-10 text-center transition-colors ${
            dragging
              ? 'border-[#FF9900] bg-[#FEBD69]/15'
              : 'border-[#888C8C] bg-[#F7F8F8] hover:border-[#232F3E]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.csv"
            onChange={handleFileInput}
            className="hidden"
          />
          <Upload className="w-8 h-8 mx-auto text-[#232F3E]" aria-hidden="true" />
          <p className="mt-3 text-[15px] font-semibold text-[#0F1111]">
            اسحب الملفات وأفلتها هنا، أو اخترها من جهازك
          </p>
          <p className="mt-1 text-xs text-[#565959]">
            المعالجة تتم محلياً بالكامل داخل المتصفح بتوقيت{' '}
            <span className="font-mono" dir="ltr">
              Africa/Cairo
            </span>{' '}
            دون رفع أي ملفات لخادم خارجي.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="h-9 px-4 rounded bg-[#232F3E] hover:bg-[#37475A] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              اختيار ملفات متعددة
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onLoadSampleData}
              className="h-9 px-4 rounded bg-white border border-[#D5D9D9] hover:bg-[#F0F2F2] text-[#0F1111] text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <FlaskConical className="w-4 h-4 text-[#C45500]" aria-hidden="true" />
              تحميل بيانات تجريبية
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDownloadSamples}
              className="h-9 px-3 rounded text-[#007185] hover:text-[#C45500] hover:underline text-sm inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              تنزيل ملفات نموذجية (.xlsx)
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        {progress && (
          <div className="mt-4 space-y-1.5" role="status" aria-live="polite">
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

        {/* Warnings */}
        {warnings.length > 0 && (
          <div className="mt-4 p-3.5 bg-[#FFF8E6] border border-[#F0C14B] rounded text-xs text-[#0F1111] flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="w-4 h-4 text-[#C45500] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <ul className="space-y-1 list-disc list-inside">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={onDismissWarnings}
              className="text-[#565959] hover:text-[#0F1111] whitespace-nowrap shrink-0"
            >
              إخفاء
            </button>
          </div>
        )}
      </section>

      {/* Two-column Raw Data Summary (Single-elevation, hairline divided) */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Concession Panel */}
        <div className="bg-white border border-[#D5D9D9] rounded-md flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#D5D9D9] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0F1111]">
                بيانات <span className="font-mono">Concession</span>
              </h2>
              <p className="text-xs text-[#565959]">
                يحتفظ بآخر{' '}
                <span className="tabular-nums font-medium text-[#0F1111]">{daysPickerLimit}</span>{' '}
                أيام مميزة فقط للفرع النشط
              </p>
            </div>
            <div className="text-left">
              <div className="text-2xl font-bold tabular-nums text-[#0F1111]" dir="ltr">
                {rawConcession.rows.length.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-[#565959]">صف محفوظ</div>
            </div>
          </div>

          <div className="grid grid-cols-4 divide-x divide-x-reverse divide-[#EAEDED] border-b border-[#D5D9D9] text-center py-3 text-xs">
            <div className="px-2">
              <div className="text-[#565959]">محفوظ (آخر دفعة)</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#067D62]" dir="ltr">
                {lastConcStats ? lastConcStats.kept.toLocaleString('en-US') : '—'}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[#565959]">فرع آخر</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#0F1111]" dir="ltr">
                {lastConcStats ? lastConcStats.skippedWh.toLocaleString('en-US') : '—'}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[#565959]">قديم / غير صالح</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#C45500]" dir="ltr">
                {lastConcStats ? lastConcStats.skippedOld.toLocaleString('en-US') : '—'}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[#565959]">مكرر</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#565959]" dir="ltr">
                {lastConcStats ? lastConcStats.skippedDup.toLocaleString('en-US') : '—'}
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 text-xs text-[#565959] flex-1 space-y-2.5">
            {latestDays.length > 0 ? (
              <div>
                <span className="text-[#0F1111] font-medium">الأيام المتاحة: </span>
                <span dir="ltr" className="font-mono text-[#0F1111]">
                  {latestDays.map((d) => `${d.display} (${d.count})`).join(' · ')}
                </span>
              </div>
            ) : (
              <p>لم يتم استيراد ملفات Concession لهذا الفرع بعد.</p>
            )}

            {rawConcession.statsHistory.length > 0 && (
              <div className="pt-2 border-t border-[#EAEDED] space-y-1">
                <div className="text-[#0F1111] font-medium">سجل الاستيراد الأخير</div>
                <ul className="space-y-1">
                  {rawConcession.statsHistory.slice(0, 4).map((log) => {
                    const st = log.stats as ConcessionImportStats;
                    return (
                      <li
                        key={log.id}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate font-mono text-[#0F1111]" dir="ltr">
                          {log.fileNames.join(', ')}
                        </span>
                        <span className="whitespace-nowrap shrink-0 tabular-nums" dir="ltr">
                          +{st.kept} · wh:{st.skippedWh} · old:{st.skippedOld} · dup:{st.skippedDup}{' '}
                          · {formatShortTime(log.importedAt)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Outbound Panel */}
        <div className="bg-white border border-[#D5D9D9] rounded-md flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#D5D9D9] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0F1111]">
                بيانات <span className="font-mono">Outbound</span>
              </h2>
              <p className="text-xs text-[#565959]">
                محاذاة الأعمدة مع أول ملف · توحيد التوقيت إلى{' '}
                <span className="font-mono" dir="ltr">
                  YYYY-MM-DD HH:MM:SS
                </span>
              </p>
            </div>
            <div className="text-left">
              <div className="text-2xl font-bold tabular-nums text-[#0F1111]" dir="ltr">
                {rawOutbound.rows.length.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-[#565959]">صف محفوظ</div>
            </div>
          </div>

          <div className="grid grid-cols-4 divide-x divide-x-reverse divide-[#EAEDED] border-b border-[#D5D9D9] text-center py-3 text-xs">
            <div className="px-2">
              <div className="text-[#565959]">محفوظ (آخر دفعة)</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#067D62]" dir="ltr">
                {lastOutStats ? lastOutStats.kept.toLocaleString('en-US') : '—'}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[#565959]">فرع آخر</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#0F1111]" dir="ltr">
                {lastOutStats ? lastOutStats.skippedWh.toLocaleString('en-US') : '—'}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[#565959]">غير Outbound</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#C45500]" dir="ltr">
                {lastOutStats ? lastOutStats.skippedProc.toLocaleString('en-US') : '—'}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[#565959]">مكرر</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-[#565959]" dir="ltr">
                {lastOutStats ? lastOutStats.skippedDup.toLocaleString('en-US') : '—'}
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 text-xs text-[#565959] flex-1 space-y-2.5">
            {rawOutbound.canonicalHeaders.length > 0 ? (
              <div>
                <span className="text-[#0F1111] font-medium">
                  الأعمدة القياسية ({rawOutbound.canonicalHeaders.length}):{' '}
                </span>
                <span className="font-mono text-[#0F1111]" dir="ltr">
                  {rawOutbound.canonicalHeaders.slice(0, 12).join(', ')}
                  {rawOutbound.canonicalHeaders.length > 12 ? ' ...' : ''}
                </span>
              </div>
            ) : (
              <p>لم يتم استيراد ملفات Outbound لهذا الفرع بعد.</p>
            )}

            {rawOutbound.statsHistory.length > 0 && (
              <div className="pt-2 border-t border-[#EAEDED] space-y-1">
                <div className="text-[#0F1111] font-medium">سجل الاستيراد الأخير</div>
                <ul className="space-y-1">
                  {rawOutbound.statsHistory.slice(0, 4).map((log) => {
                    const st = log.stats as OutboundImportStats;
                    return (
                      <li
                        key={log.id}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate font-mono text-[#0F1111]" dir="ltr">
                          {log.fileNames.join(', ')}
                        </span>
                        <span className="whitespace-nowrap shrink-0 tabular-nums" dir="ltr">
                          +{st.kept} · wh:{st.skippedWh} · proc:{st.skippedProc} · dup:{st.skippedDup}{' '}
                          · {formatShortTime(log.importedAt)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Quick Raw Data Preview */}
      {(rawConcession.rows.length > 0 || rawOutbound.rows.length > 0) && (
        <section className="bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
          <div className="px-5 py-3 bg-[#F7F8F8] border-b border-[#D5D9D9] flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#0F1111]">
              معاينة سريعة للبيانات الخام الموحّدة (أول 12 صفاً)
            </span>
            <div className="inline-flex items-center gap-1 p-0.5 bg-[#EAEDED] rounded">
              <button
                type="button"
                onClick={() => setPreviewTab((t) => (t === 'concession' ? 'none' : 'concession'))}
                className={`px-3 py-1 text-xs rounded transition-colors ${
                  previewTab === 'concession'
                    ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                    : 'text-[#565959] hover:text-[#0F1111]'
                }`}
              >
                Concession ({rawConcession.rows.length})
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab((t) => (t === 'outbound' ? 'none' : 'outbound'))}
                className={`px-3 py-1 text-xs rounded transition-colors ${
                  previewTab === 'outbound'
                    ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                    : 'text-[#565959] hover:text-[#0F1111]'
                }`}
              >
                Outbound ({rawOutbound.rows.length})
              </button>
            </div>
          </div>

          {previewTab === 'concession' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F0F2F2] text-[#0F1111] border-b border-[#D5D9D9]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">ship_day</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">Order ID</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">ASIN</th>
                    <th className="px-3 py-2 text-right font-semibold">Product</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">Reason</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEDED]">
                  {rawConcession.rows.slice(0, 12).map((r) => (
                    <tr key={r.fingerprint} className="hover:bg-[#F7F8F8]">
                      <td className="px-3 py-2 font-mono tabular-nums ltr-cell whitespace-nowrap">
                        {r.shipDay}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums ltr-cell whitespace-nowrap">
                        {r.orderId}
                      </td>
                      <td className="px-3 py-2 font-mono ltr-cell whitespace-nowrap">{r.asin}</td>
                      <td className="px-3 py-2 max-w-xs truncate">{r.product}</td>
                      <td className="px-3 py-2 ltr-cell whitespace-nowrap">{r.concessionReason}</td>
                      <td className="px-3 py-2 font-mono tabular-nums ltr-cell">{r.quantity || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {previewTab === 'outbound' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F0F2F2] text-[#0F1111] border-b border-[#D5D9D9]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">timestamp</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">referenceIdValue</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">refType</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">ASIN</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">location</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">picker</th>
                    <th className="px-3 py-2 text-left font-semibold ltr-cell">process</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEDED]">
                  {rawOutbound.rows.slice(0, 12).map((r) => (
                    <tr key={r.dedupKey} className="hover:bg-[#F7F8F8]">
                      <td className="px-3 py-2 font-mono tabular-nums ltr-cell whitespace-nowrap">
                        {r.timestamp || '—'}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums ltr-cell whitespace-nowrap">
                        {r.referenceIdValue}
                      </td>
                      <td className="px-3 py-2 font-mono ltr-cell whitespace-nowrap text-[#565959]">
                        {r.referenceIdType || '—'}
                      </td>
                      <td className="px-3 py-2 font-mono ltr-cell whitespace-nowrap">{r.asin}</td>
                      <td className="px-3 py-2 font-mono ltr-cell whitespace-nowrap">{r.location || '—'}</td>
                      <td className="px-3 py-2 font-mono ltr-cell whitespace-nowrap">{r.picker || '—'}</td>
                      <td className="px-3 py-2 font-mono ltr-cell whitespace-nowrap text-[#565959]">
                        {r.process || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
