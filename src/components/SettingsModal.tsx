import { Download, Plus, RotateCcw, Search, Star, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_REASONS,
  normalizeReason,
  resolveCoreReasons,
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

  const hiddenNormSet = useMemo(
    () => new Set((config.hiddenReasons ?? []).map(normalizeReason)),
    [config.hiddenReasons],
  );

  const visibleBuiltInReasons = useMemo(
    () => ALL_REASONS.filter((r) => !hiddenNormSet.has(normalizeReason(r))),
    [hiddenNormSet],
  );

  const knownList = useMemo(
    () => [...visibleBuiltInReasons, ...config.customReasons],
    [visibleBuiltInReasons, config.customReasons],
  );

  const unknownReasons = useMemo(
    () => detectUnknownReasons(rawConcession.rows, [...ALL_REASONS, ...config.customReasons]),
    [rawConcession.rows, config.customReasons],
  );

  const enabledNormSet = useMemo(
    () => new Set(config.enabledReasons.map(normalizeReason)),
    [config.enabledReasons],
  );

  const coreList = useMemo(
    () => resolveCoreReasons(config.coreReasons),
    [config.coreReasons],
  );

  const coreNormSet = useMemo(
    () => new Set(coreList.map(normalizeReason)),
    [coreList],
  );

  const visibleCoreReasons = useMemo(
    () => knownList.filter((r) => coreNormSet.has(normalizeReason(r))),
    [knownList, coreNormSet],
  );

  const newReasonNormSet = useMemo(
    () => new Set((config.newReasons ?? []).map(normalizeReason)),
    [config.newReasons],
  );

  const filteredReasons = useMemo(() => {
    const q = reasonQuery.trim().toLowerCase();
    if (!q) return knownList;
    return knownList.filter((r) => r.toLowerCase().includes(q));
  }, [knownList, reasonQuery]);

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
    const isBuiltIn = ALL_REASONS.some((r) => normalizeReason(r) === norm);
    const nextHidden = (config.hiddenReasons ?? []).filter((r) => normalizeReason(r) !== norm);
    const alreadyCustom = config.customReasons.some((r) => normalizeReason(r) === norm);
    const nextCustom = isBuiltIn || alreadyCustom ? config.customReasons : [...config.customReasons, trimmed];
    const nextEnabled =
      enableImmediately && !enabledNormSet.has(norm)
        ? [...config.enabledReasons, trimmed]
        : config.enabledReasons;
    const nextNew = (config.newReasons ?? []).filter((r) => normalizeReason(r) !== norm);
    onUpdateConfig({
      ...config,
      customReasons: nextCustom,
      hiddenReasons: nextHidden,
      enabledReasons: nextEnabled,
      newReasons: nextNew,
    });
    setNewReason('');
  }

  function toggleCoreReason(reason: string) {
    const norm = normalizeReason(reason);
    const isCurrentlyCore = coreNormSet.has(norm);
    const nextCore = isCurrentlyCore
      ? coreList.filter((r) => normalizeReason(r) !== norm)
      : [...coreList, reason];
    onUpdateConfig({
      ...config,
      coreReasons: nextCore,
    });
  }

  function removeReason(reason: string) {
    const norm = normalizeReason(reason);
    const isBuiltIn = ALL_REASONS.some((r) => normalizeReason(r) === norm);
    const nextHidden = isBuiltIn
      ? Array.from(new Set([...(config.hiddenReasons ?? []), reason]))
      : (config.hiddenReasons ?? []);
    onUpdateConfig({
      ...config,
      customReasons: config.customReasons.filter((r) => normalizeReason(r) !== norm),
      hiddenReasons: nextHidden,
      enabledReasons: config.enabledReasons.filter((r) => normalizeReason(r) !== norm),
      coreReasons: coreList.filter((r) => normalizeReason(r) !== norm),
      newReasons: (config.newReasons ?? []).filter((r) => normalizeReason(r) !== norm),
    });
  }

  function restoreHiddenReasons() {
    onUpdateConfig({ ...config, hiddenReasons: [] });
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
      className="animate-backdrop-fade fixed inset-0 z-50 flex items-center justify-center bg-[#0D1218]/45 backdrop-blur-[4px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-pop w-full max-w-2xl glass-modal rounded-[24px] overflow-hidden flex flex-col max-h-[88vh] text-[#151C24] dark:text-[#F1F5F9]">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
            <h2
              id="settings-modal-title"
              className="font-heading text-[18px] sm:text-[20px] font-bold tracking-tight text-[#151C24] dark:text-[#F1F5F9]"
            >
              {t('Settings', 'الإعدادات')}
            </h2>
            <span className="text-xs sm:text-[13px] font-mono font-medium text-[#44474B] dark:text-[#B8C1CE]" dir="ltr">
              · {branch}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close', 'إغلاق')}
            className="spring-press w-9 h-9 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Underline Tabs */}
        <div className="px-5 sm:px-6 border-b border-black/10 dark:border-white/12 flex items-center gap-5 sm:gap-6 overflow-x-auto shrink-0">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-2.5 text-[13px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#FF9900] text-[#151C24] dark:text-[#F1F5F9] font-semibold'
                    : 'border-transparent text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white font-medium'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 sm:py-5">
          {tab === 'reasons' && (
            <div className="space-y-3.5">
              {/* Unknown reasons banner if any exist in imported data */}
              {unknownReasons.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#F5B567] dark:border-[#B45309] text-xs space-y-2">
                  <div className="font-semibold text-[#7A3E00] dark:text-[#FDE68A]">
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
                        className="spring-press h-7 px-3 bg-white dark:bg-[#131A22] border border-[#F5B567] dark:border-[#FF9900] hover:bg-[#FF9900] hover:text-[#131A22] text-[#151C24] dark:text-[#F1F5F9] rounded-full font-medium inline-flex items-center gap-1"
                        dir="ltr"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>{ur}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(config.newReasons?.length ?? 0) > 0 && (
                <div className="p-3.5 rounded-2xl bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#F5B567] dark:border-[#B45309] text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#7A3E00] dark:text-[#FDE68A]">
                    {t(
                      `${config.newReasons!.length} auto-detected new reason(s) added as disabled. Toggle any reason to review and enable it.`,
                      `في ${config.newReasons!.length} سبب جديد اتضافوا متعطلين لوحدهم. راجعهم وشغّل اللي محتاجه.`,
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ ...config, newReasons: [] })}
                    className="spring-press h-7 px-3 bg-white dark:bg-[#131A22] border border-[#F5B567] dark:border-[#FF9900] hover:bg-[#FFF4E0] dark:hover:bg-[#3A2200] text-[#151C24] dark:text-[#F1F5F9] rounded-full font-semibold whitespace-nowrap"
                  >
                    {t('Mark reviewed', 'تمام، اتراجعوا')}
                  </button>
                </div>
              )}

              {/* Search + quick actions */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[170px]">
                  <Search
                    className="w-4 h-4 text-[#44474B] dark:text-[#B8C1CE] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={reasonQuery}
                    onChange={(e) => setReasonQuery(e.target.value)}
                    placeholder={t('Filter reasons...', 'بحث في الأسباب...')}
                    className="w-full h-9 ps-9 pe-3.5 text-[13px] bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/70 dark:placeholder:text-[#B8C1CE]/70 focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({ ...config, enabledReasons: [...visibleCoreReasons] })
                  }
                  className="spring-press h-9 px-3.5 text-xs font-semibold bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full whitespace-nowrap"
                >
                  {t(`Core (${visibleCoreReasons.length})`, `الأساسية (${visibleCoreReasons.length})`)}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateConfig({ ...config, enabledReasons: [...knownList] })}
                  className="spring-press h-9 px-3.5 text-xs font-semibold bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full whitespace-nowrap"
                >
                  {t('All', 'الكل')}
                </button>
                {(config.hiddenReasons?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={restoreHiddenReasons}
                    className="spring-press h-9 px-3.5 text-xs font-semibold bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#F5B567] dark:border-[#B45309] text-[#7A3E00] dark:text-[#FDE68A] rounded-full whitespace-nowrap inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {t(
                        `Restore (${config.hiddenReasons!.length})`,
                        `استرجاع (${config.hiddenReasons!.length})`,
                      )}
                    </span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-[#44474B] dark:text-[#B8C1CE]">
                {t(
                  'Tap the star to mark a reason as Core, or the trash icon to delete it from this branch.',
                  'دوس على النجمة لتحديد السبب كـ Core (أساسي)، أو سلة المهملات لحذفه من الفرع.',
                )}
              </p>

              {/* Reason checkboxes — SOLID card inside glass modal */}
              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] divide-y divide-[#E2E6EC] dark:divide-[#263140] max-h-64 overflow-y-auto">
                {filteredReasons.map((reason) => {
                  const norm = normalizeReason(reason);
                  const checked = enabledNormSet.has(norm);
                  const isCore = coreNormSet.has(norm);
                  const isNew = newReasonNormSet.has(norm);
                  return (
                    <div
                      key={reason}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs sm:text-[13px] hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C] transition-colors"
                    >
                      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleReason(reason)}
                          className="w-4 h-4 accent-[#FF9900] rounded shrink-0"
                        />
                        <span
                          className="truncate text-[#151C24] dark:text-[#F1F5F9] font-medium"
                          dir="ltr"
                          title={reason}
                        >
                          {reason}
                        </span>
                      </label>
                      <span className="flex items-center gap-1 shrink-0">
                        {isNew && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#F5B567]/70 dark:border-[#B45309] text-[#7A3E00] dark:text-[#FDE68A] rounded-full">
                            {t('New', 'جديد')}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleCoreReason(reason)}
                          aria-pressed={isCore}
                          aria-label={
                            isCore
                              ? t(`Remove ${reason} from Core`, `إزالة ${reason} من الأساسي`)
                              : t(`Mark ${reason} as Core`, `تحديد ${reason} كأساسي`)
                          }
                          title={
                            isCore
                              ? t('Core reason (click to remove)', 'سبب أساسي (دوس للإزالة)')
                              : t('Mark as Core reason', 'حدد كسبب أساسي (Core)')
                          }
                          className={`spring-press h-7 px-2 rounded-full inline-flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                            isCore
                              ? 'bg-[#FFEEE0] dark:bg-[#4A2800] text-[#9A4E00] dark:text-[#FFBD59] border border-[#F5B567]/70 dark:border-[#B45309]'
                              : 'text-[#8D95A0] hover:text-[#151C24] dark:hover:text-[#F1F5F9] hover:bg-black/5 dark:hover:bg-white/10 border border-transparent'
                          }`}
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${isCore ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                          {isCore && <span className="hidden sm:inline">{t('Core', 'أساسي')}</span>}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeReason(reason)}
                          aria-label={t(`Delete ${reason}`, `حذف ${reason}`)}
                          title={t('Delete reason', 'حذف السبب')}
                          className="spring-press p-1.5 rounded-full text-[#44474B] dark:text-[#B8C1CE] hover:text-[#BA1A1A] dark:hover:text-[#FECACA] hover:bg-[#FFDAD6]/60 dark:hover:bg-[#5C1414]/60"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                  );
                })}
                {filteredReasons.length === 0 && (
                  <div className="py-8 text-center text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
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
                className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  placeholder={t('Add custom reason...', 'إضافة سبب مخصص...')}
                  className="flex-1 min-w-[180px] h-9 px-3.5 text-[13px] bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] placeholder:text-[#44474B]/70 dark:placeholder:text-[#B8C1CE]/70 focus:outline-none focus:border-[#FF9900]"
                  dir="ltr"
                />
                <button
                  type="submit"
                  disabled={!newReason.trim()}
                  className="spring-press h-9 px-4 text-[13px] font-semibold bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Add', 'إضافة')}</span>
                </button>
              </form>
            </div>
          )}

          {tab === 'rules' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-[13px] font-semibold text-[#151C24] dark:text-[#F1F5F9] block">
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
                    className="w-full h-9 px-3.5 text-sm bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                  <span className="text-xs text-[#44474B] dark:text-[#B8C1CE] block">
                    {t('Default: 10s (wraps midnight)', 'الافتراضي: 10 ثواني (بيعدي نص الليل لوحده)')}
                  </span>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-[13px] font-semibold text-[#151C24] dark:text-[#F1F5F9] block">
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
                    className="w-full h-9 px-3.5 text-sm bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] rounded-full text-[#151C24] dark:text-[#F1F5F9] tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                  <span className="text-xs text-[#44474B] dark:text-[#B8C1CE] block">
                    {t('Default: 7 distinct dates', 'الافتراضي: 7 أيام')}
                  </span>
                </label>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] divide-y divide-[#E2E6EC] dark:divide-[#263140] overflow-hidden">
                <label className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C] transition-colors">
                  <div>
                    <div className="text-[13px] sm:text-sm font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                      {t('Sort newest first', 'رتّب من الجديد للقديم')}
                    </div>
                    <div className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                      {t('Default: oldest first (ascending)', 'الافتراضي: من القديم للجديد')}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.sortDescending}
                    onChange={(e) =>
                      onUpdateConfig({ ...config, sortDescending: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#FF9900] shrink-0"
                  />
                </label>

                <label className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1A222C] transition-colors">
                  <div>
                    <div className="text-[13px] sm:text-sm font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                      {t('Include headers when copying', 'انسخ العناوين مع الجدول')}
                    </div>
                    <div className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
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
                    className="w-4 h-4 accent-[#FF9900] shrink-0"
                  />
                </label>
              </div>

              <div className="px-4 py-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140] text-xs text-[#44474B] dark:text-[#B8C1CE]">
                {t(
                  'Deduplication rule: always Order ID + ASIN (same Order ID with a different ASIN is kept).',
                  'قاعدة التكرار ثابتة: Order ID + ASIN. نفس الـ Order ID مع ASIN تاني مش بيتحسب مكرر.',
                )}
              </div>

              <div className="flex items-center justify-start pt-1">
                <button
                  type="button"
                  onClick={onResetDefaults}
                  className="spring-press h-9 px-4 text-xs sm:text-[13px] font-medium bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Reset to Defaults', 'رجّع للافتراضي')}</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] p-4 sm:p-5 space-y-3">
                <div>
                  <div className="text-sm font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                    {t('Branch Backup (JSON)', 'نسخة احتياطية للفرع (JSON)')}
                  </div>
                  <p className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-1">
                    {t(
                      `Saves settings, raw rows (${branchState.rawConcession.rows.length} / ${branchState.rawOutbound.rows.length}), and outputs for ${branch}.`,
                      `بتحفظ الإعدادات والملفات الخام (${branchState.rawConcession.rows.length} / ${branchState.rawOutbound.rows.length}) والنتايج لفرع ${branch}.`,
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadSnapshotJson(buildBranchSnapshot(branchState))}
                    className="spring-press h-9 px-4 text-[13px] font-medium bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#EEF1F5] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('Export JSON', 'نزّل JSON')}</span>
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
                    className="spring-press h-9 px-4 text-[13px] font-medium bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#EEF1F5] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('Import JSON', 'ارفع JSON')}</span>
                  </button>
                </div>

                {pendingSnap && (
                  <div className="p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] text-xs space-y-2.5">
                    <div className="text-[#151C24] dark:text-[#F1F5F9]">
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
                        className="spring-press h-8 px-4 bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] font-semibold rounded-full disabled:opacity-55"
                      >
                        {t('Restore to', 'رجّع لفرع')} {pendingSnap.branch}
                      </button>
                      {pendingSnap.branch !== branch && (
                        <button
                          type="button"
                          disabled={importingSnap}
                          onClick={() => commitSnap('active')}
                          className="spring-press h-8 px-4 bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F3F5F8] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] font-medium rounded-full disabled:opacity-55"
                        >
                          {t('Load into', 'حمّل في')} {branch}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingSnap(null)}
                        className="h-8 px-3 text-[#44474B] dark:text-[#B8C1CE] hover:text-[#151C24] dark:hover:text-white rounded-full"
                      >
                        {t('Cancel', 'إلغاء')}
                      </button>
                    </div>
                  </div>
                )}
                {snapError && (
                  <p className="text-xs font-medium text-[#BA1A1A] dark:text-[#FECACA]">{snapError}</p>
                )}
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#131A22] border border-[#C5C6CB] dark:border-[#364152] p-4 sm:p-5 space-y-3">
                <div>
                  <div className="text-sm font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                    {t('Sample Excel Files', 'ملفات تجربة')}
                  </div>
                  <p className="text-xs text-[#44474B] dark:text-[#B8C1CE] mt-1">
                    {t(
                      `Download sample Concession and Outbound workbooks formatted for ${branch}.`,
                      `نزّل ملفات Concession و Outbound تجريبية جاهزة لفرع ${branch}.`,
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onDownloadSamples}
                  className="spring-press h-9 px-4 text-[13px] font-medium bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#EEF1F5] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] rounded-full inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Download Samples', 'نزّل ملفات تجربة')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 bg-white/60 dark:bg-[#131A22]/60 border-t border-black/8 dark:border-white/10 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="spring-press h-9 px-6 text-[13px] font-semibold bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] rounded-full shadow-sm"
          >
            {t('Done', 'تم')}
          </button>
        </div>
      </div>
    </div>
  );
}
