import { Download, Plus, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_REASONS,
  CORE_REASON_SET,
  DEFAULT_ENABLED_REASONS,
  normalizeReason,
} from '../constants';
import { useI18n } from '../i18n';
import { downloadSnapshotJson } from '../lib/exporter';
import { detectUnknownReasons } from '../lib/parsers';
import { buildBranchSnapshot, parseAndValidateSnapshot } from '../lib/storage';
import type { BranchConfig, BranchSnapshot, BranchState } from '../types';

type SettingsTab = 'reasons' | 'rules' | 'data';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  branchState: BranchState;
  onUpdateConfig: (next: BranchConfig) => void;
  onResetDefaults: () => void;
  onDownloadSamples: () => void;
  onImportSnapshot: (snapshot: BranchSnapshot, target: 'active' | 'snapshot-branch') => Promise<void>;
  onClose: () => void;
}

export function SettingsModal({
  open,
  initialTab = 'reasons',
  branchState,
  onUpdateConfig,
  onResetDefaults,
  onDownloadSamples,
  onImportSnapshot,
  onClose,
}: SettingsModalProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [reasonQuery, setReasonQuery] = useState('');
  const [newReason, setNewReason] = useState('');
  const [pendingSnap, setPendingSnap] = useState<BranchSnapshot | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [importingSnap, setImportingSnap] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const { config, branch, rawConcession } = branchState;

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setPendingSnap(null);
      setSnapError(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const knownList = useMemo(
    () => [...ALL_REASONS, ...config.customReasons],
    [config.customReasons],
  );

  const unknownReasons = useMemo(
    () => detectUnknownReasons(rawConcession.rows, knownList),
    [rawConcession.rows, knownList],
  );

  const enabledNormSet = useMemo(
    () => new Set(config.enabledReasons.map(normalizeReason)),
    [config.enabledReasons],
  );

  const newReasonNormSet = useMemo(
    () => new Set((config.newReasons ?? []).map(normalizeReason)),
    [config.newReasons],
  );

  const filteredReasons = useMemo(() => {
    const q = reasonQuery.trim().toLowerCase();
    const combined = [...ALL_REASONS, ...config.customReasons];
    if (!q) return combined;
    return combined.filter((r) => r.toLowerCase().includes(q));
  }, [config.customReasons, reasonQuery]);

  if (!open) return null;

  function toggleReason(reason: string) {
    const norm = normalizeReason(reason);
    const exists = config.enabledReasons.some((r) => normalizeReason(r) === norm);
    const next = exists
      ? config.enabledReasons.filter((r) => normalizeReason(r) !== norm)
      : [...config.enabledReasons, reason];
    const nextNew = (config.newReasons ?? []).filter((r) => normalizeReason(r) !== norm);
    onUpdateConfig({ ...config, enabledReasons: next, newReasons: nextNew });
  }

  function addCustomReason(raw: string, enableImmediately = true) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const norm = normalizeReason(trimmed);
    const alreadyKnown = knownList.some((r) => normalizeReason(r) === norm);
    const nextCustom = alreadyKnown ? config.customReasons : [...config.customReasons, trimmed];
    const nextEnabled =
      enableImmediately && !enabledNormSet.has(norm)
        ? [...config.enabledReasons, trimmed]
        : config.enabledReasons;
    const nextNew = (config.newReasons ?? []).filter((r) => normalizeReason(r) !== norm);
    onUpdateConfig({
      ...config,
      customReasons: nextCustom,
      enabledReasons: nextEnabled,
      newReasons: nextNew,
    });
    setNewReason('');
  }

  function removeCustomReason(reason: string) {
    const norm = normalizeReason(reason);
    onUpdateConfig({
      ...config,
      customReasons: config.customReasons.filter((r) => normalizeReason(r) !== norm),
      enabledReasons: config.enabledReasons.filter((r) => normalizeReason(r) !== norm),
      newReasons: (config.newReasons ?? []).filter((r) => normalizeReason(r) !== norm),
    });
  }

  async function handleSnapFile(e: React.ChangeEvent<HTMLInputElement>) {
    setSnapError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const snap = parseAndValidateSnapshot(await file.text());
      setPendingSnap(snap);
    } catch (err) {
      setPendingSnap(null);
      setSnapError(err instanceof Error ? err.message : t('Invalid JSON file.', 'ملف JSON غير صالح.'));
    }
  }

  async function commitSnap(target: 'active' | 'snapshot-branch') {
    if (!pendingSnap) return;
    setImportingSnap(true);
    setSnapError(null);
    try {
      await onImportSnapshot(pendingSnap, target);
      setPendingSnap(null);
      onClose();
    } catch (err) {
      setSnapError(err instanceof Error ? err.message : t('Import failed.', 'فشل الاستيراد.'));
    } finally {
      setImportingSnap(false);
    }
  }

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: 'reasons', label: `${t('Reasons', 'الأسباب')} (${config.enabledReasons.length})` },
    { id: 'rules', label: t('Rules', 'القواعد') },
    { id: 'data', label: t('Backup & Samples', 'نسخة احتياطية') },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white border border-[#D5D9D9] rounded-md shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="px-5 py-3 bg-[#F0F2F2] border-b border-[#D5D9D9] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 id="settings-modal-title" className="text-[15px] font-semibold text-[#0F1111]">
              {t('Settings', 'الإعدادات')}
            </h2>
            <span className="text-xs font-mono text-[#565959]" dir="ltr">
              · {branch}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close', 'إغلاق')}
            className="p-1 text-[#565959] hover:text-[#0F1111] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 border-b border-[#EAEDED] flex items-center gap-5 shrink-0 bg-white">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#FF9900] text-[#0F1111] font-semibold'
                    : 'border-transparent text-[#565959] hover:text-[#0F1111]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'reasons' && (
            <div className="space-y-3.5">
              {/* Unknown reasons banner if any exist in imported data */}
              {unknownReasons.length > 0 && (
                <div className="p-3 bg-[#FFF8EB] border border-[#F0D194] rounded text-xs space-y-2">
                  <div className="font-medium text-[#7A4F01]">
                    {t(
                      `${unknownReasons.length} new reason(s) found in imported data:`,
                      `لقينا ${unknownReasons.length} سبب جديد في الملف:`,
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {unknownReasons.map((ur) => (
                      <button
                        key={ur}
                        type="button"
                        onClick={() => addCustomReason(ur, true)}
                        className="h-6 px-2 bg-white border border-[#E5B85C] hover:bg-[#FF9900] text-[#0F1111] rounded inline-flex items-center gap-1 transition-colors"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>{ur}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(config.newReasons?.length ?? 0) > 0 && (
                <div className="p-3 bg-[#FFF8EB] border border-[#F0D194] rounded text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[#7A4F01]">
                    {t(
                      `${config.newReasons!.length} auto-detected new reason(s) added as disabled. Toggle any reason to review and enable it.`,
                      `في ${config.newReasons!.length} سبب جديد اتضافوا متعطلين لوحدهم. راجعهم وشغّل اللي محتاجه.`,
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ ...config, newReasons: [] })}
                    className="h-6 px-2 bg-white border border-[#E5B85C] hover:bg-[#FFF4E0] text-[#0F1111] rounded font-medium whitespace-nowrap"
                  >
                    {t('Mark reviewed', 'تمام، اتراجعوا')}
                  </button>
                </div>
              )}

              {/* Search + quick actions */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[160px]">
                  <Search
                    className="w-3.5 h-3.5 text-[#565959] absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={reasonQuery}
                    onChange={(e) => setReasonQuery(e.target.value)}
                    placeholder={t('Filter reasons...', 'بحث في الأسباب...')}
                    className="w-full h-8 ps-8 pe-2.5 text-xs bg-white border border-[#D5D9D9] rounded focus:outline-none focus:border-[#E47911]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({ ...config, enabledReasons: [...DEFAULT_ENABLED_REASONS] })
                  }
                  className="h-8 px-2.5 text-xs bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] rounded whitespace-nowrap"
                >
                  {t('Core (14)', 'الأساسية (14)')}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateConfig({ ...config, enabledReasons: [...knownList] })}
                  className="h-8 px-2.5 text-xs bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] rounded whitespace-nowrap"
                >
                  {t('All', 'الكل')}
                </button>
              </div>

              {/* Reason checkboxes */}
              <div className="border border-[#D5D9D9] rounded divide-y divide-[#EAEDED] max-h-64 overflow-y-auto">
                {filteredReasons.map((reason) => {
                  const norm = normalizeReason(reason);
                  const checked = enabledNormSet.has(norm);
                  const isCore = CORE_REASON_SET.has(norm);
                  const isCustom = !ALL_REASONS.includes(reason);
                  const isNew = newReasonNormSet.has(norm);
                  return (
                    <label
                      key={reason}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#F7F8F8] cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleReason(reason)}
                          className="w-3.5 h-3.5 accent-[#FF9900] rounded shrink-0"
                        />
                        <span className="truncate text-[#0F1111]" dir="ltr">
                          {reason}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {isNew && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FFF4E0] border border-[#E5B85C] text-[#7A4F01] rounded">
                            {t('New', 'جديد')}
                          </span>
                        )}
                        {isCore && <span className="text-[11px] text-[#565959]">{t('Core', 'أساسي')}</span>}
                        {isCustom && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              removeCustomReason(reason);
                            }}
                            aria-label={t('Remove custom reason', 'امسح السبب المضاف')}
                            className="text-[#888C8C] hover:text-[#B12704]"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    </label>
                  );
                })}
                {filteredReasons.length === 0 && (
                  <div className="py-6 text-center text-xs text-[#565959]">
                    {t('No matching reasons.', 'مفيش أسباب مطابقة للبحث.')}
                  </div>
                )}
              </div>

              {/* Add custom reason */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addCustomReason(newReason, true);
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  placeholder={t('Add custom reason...', 'إضافة سبب مخصص...')}
                  className="flex-1 h-8 px-2.5 text-xs bg-white border border-[#D5D9D9] rounded focus:outline-none focus:border-[#E47911]"
                  dir="ltr"
                />
                <button
                  type="submit"
                  disabled={!newReason.trim()}
                  className="h-8 px-3 text-xs font-medium bg-white border border-[#D5D9D9] hover:bg-[#F0F2F2] rounded inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('Add', 'إضافة')}
                </button>
              </form>
            </div>
          )}

          {tab === 'rules' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-[#0F1111] block">
                    {t('Pick offset (seconds)', 'فرق ثواني السحب')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={3600}
                    value={config.pickOffsetSeconds}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...config,
                        pickOffsetSeconds: Math.max(0, Math.min(3600, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full h-9 px-3 text-sm bg-white border border-[#D5D9D9] rounded tabular-nums focus:outline-none focus:border-[#E47911]"
                  />
                  <span className="text-[11px] text-[#565959] block">
                    {t('Default: 10s (wraps midnight)', 'الافتراضي: 10 ثواني (بيعدي نص الليل لوحده)')}
                  </span>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-medium text-[#0F1111] block">
                    {t('Recent days limit', 'عدد الأيام اللي بتظهر')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={config.daysPickerLimit}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...config,
                        daysPickerLimit: Math.max(1, Math.min(31, Number(e.target.value) || 7)),
                      })
                    }
                    className="w-full h-9 px-3 text-sm bg-white border border-[#D5D9D9] rounded tabular-nums focus:outline-none focus:border-[#E47911]"
                  />
                  <span className="text-[11px] text-[#565959] block">
                    {t('Default: 7 distinct dates', 'الافتراضي: 7 أيام')}
                  </span>
                </label>
              </div>

              <div className="border-t border-[#EAEDED] pt-4 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs sm:text-sm font-medium text-[#0F1111]">
                      {t('Sort newest first', 'رتّب من الجديد للقديم')}
                    </div>
                    <div className="text-[11px] text-[#565959]">
                      {t('Default: oldest first (ascending)', 'الافتراضي: من القديم للجديد')}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.sortDescending}
                    onChange={(e) =>
                      onUpdateConfig({ ...config, sortDescending: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#FF9900]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs sm:text-sm font-medium text-[#0F1111]">
                      {t('Include headers when copying', 'انسخ العناوين مع الجدول')}
                    </div>
                    <div className="text-[11px] text-[#565959]">
                      {t(
                        'Off by default for direct pasting into Google Sheets',
                        'مقفول عشان تلصق على طول في Google Sheets',
                      )}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.copyWithHeaders}
                    onChange={(e) =>
                      onUpdateConfig({ ...config, copyWithHeaders: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#FF9900]"
                  />
                </label>

                <div className="p-2.5 bg-[#F7F8F8] border border-[#EAEDED] rounded text-[11px] text-[#565959]">
                  {t(
                    'Deduplication rule: always Order ID + ASIN (same Order ID with a different ASIN is kept).',
                    'قاعدة التكرار ثابتة: Order ID + ASIN. نفس الـ Order ID مع ASIN تاني مش بيتحسب مكرر.',
                  )}
                </div>
              </div>

              <div className="border-t border-[#EAEDED] pt-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={onResetDefaults}
                  className="h-8 px-3 text-xs font-medium bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] rounded inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('Reset to Defaults', 'رجّع للافتراضي')}
                </button>
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-sm font-medium text-[#0F1111]">
                  {t('Branch Backup (JSON)', 'نسخة احتياطية للفرع (JSON)')}
                </div>
                <p className="text-xs text-[#565959]">
                  {t(
                    `Saves settings, raw rows (${branchState.rawConcession.rows.length} / ${branchState.rawOutbound.rows.length}), and outputs for ${branch}.`,
                    `بتحفظ الإعدادات والملفات الخام (${branchState.rawConcession.rows.length} / ${branchState.rawOutbound.rows.length}) والنتايج لفرع ${branch}.`,
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => downloadSnapshotJson(buildBranchSnapshot(branchState))}
                    className="h-8 px-3 text-xs font-medium bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] rounded inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('Export JSON', 'نزّل JSON')}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleSnapFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="h-8 px-3 text-xs font-medium bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] rounded inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('Import JSON', 'ارفع JSON')}
                  </button>
                </div>

                {pendingSnap && (
                  <div className="p-3 bg-[#F7F8F8] border border-[#D5D9D9] rounded text-xs space-y-2.5 mt-2">
                    <div>
                      {t('File branch:', 'الفرع في الملف:')}{' '}
                      <strong className="font-mono" dir="ltr">
                        {pendingSnap.branch}
                      </strong>{' '}
                      · {pendingSnap.rawConcession.rows.length} Concession ·{' '}
                      {pendingSnap.rawOutbound.rows.length} Outbound
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={importingSnap}
                        onClick={() => commitSnap('snapshot-branch')}
                        className="h-7 px-3 bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] font-semibold rounded disabled:opacity-60"
                      >
                        {t('Restore to', 'رجّع لفرع')} {pendingSnap.branch}
                      </button>
                      {pendingSnap.branch !== branch && (
                        <button
                          type="button"
                          disabled={importingSnap}
                          onClick={() => commitSnap('active')}
                          className="h-7 px-3 bg-white border border-[#D5D9D9] hover:bg-[#F0F2F2] rounded disabled:opacity-60"
                        >
                          {t('Load into', 'حمّل في')} {branch}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingSnap(null)}
                        className="h-7 px-2 text-[#565959] hover:text-[#0F1111]"
                      >
                        {t('Cancel', 'إلغاء')}
                      </button>
                    </div>
                  </div>
                )}
                {snapError && <p className="text-xs text-[#B12704]">{snapError}</p>}
              </div>

              <div className="border-t border-[#EAEDED] pt-4 space-y-2">
                <div className="text-sm font-medium text-[#0F1111]">
                  {t('Sample Excel Files', 'ملفات تجربة')}
                </div>
                <p className="text-xs text-[#565959]">
                  {t(
                    `Download sample Concession and Outbound workbooks formatted for ${branch}.`,
                    `نزّل ملفات Concession و Outbound تجريبية جاهزة لفرع ${branch}.`,
                  )}
                </p>
                <button
                  type="button"
                  onClick={onDownloadSamples}
                  className="h-8 px-3 text-xs font-medium bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] rounded inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('Download Samples', 'نزّل ملفات تجربة')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#F7F8F8] border-t border-[#D5D9D9] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 text-xs sm:text-sm font-semibold bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] rounded transition-colors"
          >
            {t('Done', 'تم')}
          </button>
        </div>
      </div>
    </div>
  );
}
