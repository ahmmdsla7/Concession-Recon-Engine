import { AlertCircle, Play, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ALL_REASONS,
  CORE_REASON_SET,
  DEFAULT_ENABLED_REASONS,
  normalizeReason,
} from '../constants';
import { useI18n } from '../i18n';
import { subtractOffsetWrapMidnight } from '../lib/dateUtils';
import { detectUnknownReasons, extractLatestDays } from '../lib/parsers';
import type { BranchConfig, ConcessionRow } from '../types';

interface ControlStepProps {
  branch: string;
  config: BranchConfig;
  rawConcessions: ConcessionRow[];
  rawOutboundCount: number;
  busy: boolean;
  onUpdateConfig: (next: BranchConfig) => void;
  onResetDefaults: () => void;
  onRunRecon: () => void;
  onGoImport: () => void;
}

export function ControlStep({
  branch,
  config,
  rawConcessions,
  rawOutboundCount,
  busy,
  onUpdateConfig,
  onResetDefaults,
  onRunRecon,
  onGoImport,
}: ControlStepProps) {
  const { t } = useI18n();
  const [reasonQuery, setReasonQuery] = useState('');
  const [newReason, setNewReason] = useState('');

  const allKnownReasons = useMemo(
    () => [...ALL_REASONS, ...config.customReasons],
    [config.customReasons],
  );

  const enabledNormSet = useMemo(
    () => new Set(config.enabledReasons.map(normalizeReason)),
    [config.enabledReasons],
  );

  const dayOptions = useMemo(
    () => extractLatestDays(rawConcessions, branch, config.daysPickerLimit),
    [rawConcessions, branch, config.daysPickerLimit],
  );

  const unknownReasons = useMemo(
    () => detectUnknownReasons(rawConcessions, allKnownReasons),
    [rawConcessions, allKnownReasons],
  );

  const filteredReasons = useMemo(() => {
    const q = reasonQuery.trim().toLowerCase();
    if (!q) return allKnownReasons;
    return allKnownReasons.filter((r) => r.toLowerCase().includes(q));
  }, [allKnownReasons, reasonQuery]);

  const customNormSet = useMemo(
    () => new Set(config.customReasons.map(normalizeReason)),
    [config.customReasons],
  );

  function toggleDay(iso: string) {
    const current = new Set(
      config.selectedDaysMode === 'ALL' ? dayOptions.map((d) => d.iso) : config.selectedDays,
    );
    if (current.has(iso)) current.delete(iso);
    else current.add(iso);

    onUpdateConfig({
      ...config,
      selectedDaysMode: 'CUSTOM',
      selectedDays: Array.from(current),
    });
  }

  function setAllDaysMode() {
    onUpdateConfig({
      ...config,
      selectedDaysMode: 'ALL',
      selectedDays: [],
    });
  }

  function setCustomDaysMode() {
    onUpdateConfig({
      ...config,
      selectedDaysMode: 'CUSTOM',
      selectedDays:
        config.selectedDays.length > 0 ? config.selectedDays : dayOptions.slice(0, 1).map((d) => d.iso),
    });
  }

  function toggleReason(reason: string) {
    const norm = normalizeReason(reason);
    const next = enabledNormSet.has(norm)
      ? config.enabledReasons.filter((r) => normalizeReason(r) !== norm)
      : [...config.enabledReasons, reason];
    onUpdateConfig({ ...config, enabledReasons: next });
  }

  function selectCoreOnly() {
    onUpdateConfig({ ...config, enabledReasons: [...DEFAULT_ENABLED_REASONS] });
  }

  function selectAllReasons() {
    onUpdateConfig({ ...config, enabledReasons: [...allKnownReasons] });
  }

  function deselectAllReasons() {
    onUpdateConfig({ ...config, enabledReasons: [] });
  }

  function handleAddCustomReason(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newReason.trim();
    if (!cleaned) return;
    const norm = normalizeReason(cleaned);
    const exists = allKnownReasons.some((r) => normalizeReason(r) === norm);
    const nextCustom = exists ? config.customReasons : [...config.customReasons, cleaned];
    const nextEnabled = enabledNormSet.has(norm)
      ? config.enabledReasons
      : [...config.enabledReasons, cleaned];
    onUpdateConfig({
      ...config,
      customReasons: nextCustom,
      enabledReasons: nextEnabled,
    });
    setNewReason('');
  }

  function handleRemoveCustomReason(reason: string) {
    const norm = normalizeReason(reason);
    onUpdateConfig({
      ...config,
      customReasons: config.customReasons.filter((r) => normalizeReason(r) !== norm),
      enabledReasons: config.enabledReasons.filter((r) => normalizeReason(r) !== norm),
    });
  }

  function addAllUnknownReasons() {
    if (unknownReasons.length === 0) return;
    onUpdateConfig({
      ...config,
      customReasons: [...config.customReasons, ...unknownReasons],
      enabledReasons: [...config.enabledReasons, ...unknownReasons],
    });
  }

  const canRun =
    !busy &&
    rawConcessions.length > 0 &&
    config.enabledReasons.length > 0 &&
    (config.selectedDaysMode === 'ALL' || config.selectedDays.length > 0);

  const runBlocker =
    rawConcessions.length === 0
      ? t('Import a Concession file first.', 'استورد ملف Concession أولاً.')
      : config.enabledReasons.length === 0
        ? t('Enable at least one reason.', 'فعّل سبباً واحداً على الأقل.')
        : config.selectedDaysMode === 'CUSTOM' && config.selectedDays.length === 0
          ? t('Select at least one day or choose ALL.', 'اختر يوماً واحداً على الأقل أو فعّل ALL.')
          : null;

  const sampleWrapPreview = subtractOffsetWrapMidnight('00:00:04', config.pickOffsetSeconds);

  return (
    <div className="space-y-5">
      {/* Heading Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F1111]">
            {t('2. Control & Pick Days —', '2. الإعدادات واختيار الأيام —')}{' '}
            <span className="font-mono" dir="ltr">
              {branch}
            </span>
          </h1>
          <p className="text-sm text-[#565959] mt-0.5">
            {t(
              `Isolated branch settings: ${rawConcessions.length} Concession rows · ${rawOutboundCount} Outbound rows`,
              `إعدادات معزولة لهذا الفرع: ${rawConcessions.length} صف Concession · ${rawOutboundCount} صف Outbound`,
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {runBlocker && <span className="text-xs text-[#B12704]">{runBlocker}</span>}
          <button
            type="button"
            disabled={!canRun}
            onClick={onRunRecon}
            className="h-10 px-5 rounded bg-[#FF9900] hover:bg-[#E47911] disabled:bg-[#D5D9D9] disabled:text-[#565959] text-[#0F1111] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>{t('Run Reconciliation', 'تشغيل المطابقة الآن')}</span>
          </button>
        </div>
      </div>

      {/* Main 12-col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Days Picker + Engine Config */}
        <div className="lg:col-span-5 space-y-5">
          {/* Days Picker */}
          <section className="bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D5D9D9] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F1111]">
                  {t('Pick Days', 'اختيار الأيام')}
                </h2>
                <p className="text-xs text-[#565959]">
                  {t(
                    `Latest ${config.daysPickerLimit} distinct dates for`,
                    `أحدث ${config.daysPickerLimit} أيام مميزة للفرع`,
                  )}{' '}
                  <span className="font-mono" dir="ltr">
                    {branch}
                  </span>
                </p>
              </div>

              <div className="inline-flex items-center p-0.5 bg-[#EAEDED] rounded text-xs">
                <button
                  type="button"
                  onClick={setAllDaysMode}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    config.selectedDaysMode === 'ALL'
                      ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                      : 'text-[#565959] hover:text-[#0F1111]'
                  }`}
                >
                  ALL
                </button>
                <button
                  type="button"
                  onClick={setCustomDaysMode}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    config.selectedDaysMode === 'CUSTOM'
                      ? 'bg-white text-[#0F1111] font-semibold shadow-2xs'
                      : 'text-[#565959] hover:text-[#0F1111]'
                  }`}
                >
                  {t('Custom', 'مخصص')}
                </button>
              </div>
            </div>

            {dayOptions.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-[#565959] space-y-2.5">
                <p>
                  {t(
                    'No Concession dates imported for this branch yet.',
                    'لا توجد تواريخ Concession مستوردة لهذا الفرع بعد.',
                  )}
                </p>
                <button
                  type="button"
                  onClick={onGoImport}
                  className="text-[#007185] hover:text-[#C45500] hover:underline font-medium"
                >
                  {t('Back to Import Step', 'العودة إلى خطوة الاستيراد')}
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[#EAEDED]">
                {dayOptions.map((day) => {
                  const checked =
                    config.selectedDaysMode === 'ALL' || config.selectedDays.includes(day.iso);
                  return (
                    <li key={day.iso}>
                      <label className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#F7F8F8] cursor-pointer">
                        <span className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDay(day.iso)}
                            className="w-4 h-4 accent-[#232F3E] rounded"
                          />
                          <span className="font-mono text-sm text-[#0F1111]" dir="ltr">
                            {day.display}
                          </span>
                          <span className="font-mono text-xs text-[#565959]" dir="ltr">
                            {day.iso}
                          </span>
                        </span>
                        <span className="text-xs text-[#565959] tabular-nums whitespace-nowrap">
                          {day.count.toLocaleString('en-US')} {t('rows', 'صف')}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Engine Config */}
          <section className="bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D5D9D9] flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-[#0F1111]">
                {t('Engine Settings (CONFIG)', 'إعدادات المحرك (CONFIG)')}
              </h2>
              <button
                type="button"
                onClick={onResetDefaults}
                className="text-xs text-[#007185] hover:text-[#C45500] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                {t('Reset to Defaults', 'إعادة للافتراضي')}
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* PICK_OFFSET_SECONDS */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pick-offset-input" className="text-sm font-medium text-[#0F1111]">
                    {t('Pick time offset (seconds)', 'إزاحة وقت الالتقاط (بالثواني)')}
                  </label>
                  <span className="font-mono text-xs text-[#565959]" dir="ltr">
                    PICK_OFFSET_SECONDS
                  </span>
                </div>
                <input
                  id="pick-offset-input"
                  type="number"
                  min={0}
                  max={3600}
                  value={config.pickOffsetSeconds}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(3600, Number(e.target.value) || 0));
                    onUpdateConfig({ ...config, pickOffsetSeconds: val });
                  }}
                  dir="ltr"
                  className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-[#888C8C] rounded text-[#0F1111]"
                />
                <p className="text-xs text-[#565959]">
                  {t(
                    'Subtracted from pickTime for column 7 (Pick Timestamp), wrapping across midnight:',
                    'يُطرح من pickTime للعمود 7 (Pick Timestamp) مع الالتفاف حول منتصف الليل:',
                  )}{' '}
                  <span className="font-mono text-[#0F1111]" dir="ltr">
                    00:00:04 → {sampleWrapPreview}
                  </span>
                </p>
              </div>

              {/* SORT_DESCENDING */}
              <div className="pt-3 border-t border-[#EAEDED] flex items-center justify-between gap-3">
                <div>
                  <label
                    htmlFor="sort-desc-toggle"
                    className="text-sm font-medium text-[#0F1111] block"
                  >
                    {t('Sort descending by date & time', 'ترتيب تنازلي حسب التاريخ والوقت')}
                  </label>
                  <span className="text-xs text-[#565959]">
                    <span className="font-mono" dir="ltr">
                      SORT_DESCENDING
                    </span>{' '}
                    —{' '}
                    {config.sortDescending
                      ? t('Newest first', 'الأحدث أولاً')
                      : t('Oldest first (default)', 'الأقدم أولاً (افتراضي)')}
                  </span>
                </div>
                <input
                  id="sort-desc-toggle"
                  type="checkbox"
                  checked={config.sortDescending}
                  onChange={(e) =>
                    onUpdateConfig({ ...config, sortDescending: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#232F3E]"
                />
              </div>

              {/* DAYS_PICKER_LIMIT */}
              <div className="pt-3 border-t border-[#EAEDED] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="days-limit-input" className="text-sm font-medium text-[#0F1111]">
                    {t('Retained days limit', 'حد الأيام المحتفظ بها')}
                  </label>
                  <span className="font-mono text-xs text-[#565959]" dir="ltr">
                    DAYS_PICKER_LIMIT
                  </span>
                </div>
                <input
                  id="days-limit-input"
                  type="number"
                  min={1}
                  max={31}
                  value={config.daysPickerLimit}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(31, Number(e.target.value) || 7));
                    onUpdateConfig({ ...config, daysPickerLimit: val });
                  }}
                  dir="ltr"
                  className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-[#888C8C] rounded text-[#0F1111]"
                />
              </div>
            </div>
          </section>
        </div>

        {/* 33 Concession Reasons */}
        <section className="lg:col-span-7 bg-white border border-[#D5D9D9] rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D5D9D9] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0F1111]">
                {t('Concession Reasons', 'أسباب التنازل')} ({ALL_REASONS.length}
                {config.customReasons.length > 0
                  ? ` + ${config.customReasons.length} ${t('custom', 'مخصص')}`
                  : ''}
                )
              </h2>
              <p className="text-xs text-[#565959]">
                {t('Enabled:', 'المفعّل حالياً:')}{' '}
                <strong className="text-[#0F1111] tabular-nums">
                  {config.enabledReasons.length}
                </strong>{' '}
                · {t('Default:', 'الافتراضي:')}{' '}
                <span className="tabular-nums">{DEFAULT_ENABLED_REASONS.length}</span> Core
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={selectCoreOnly}
                className="h-8 px-2.5 rounded bg-[#F7F8F8] border border-[#D5D9D9] hover:bg-[#EAEDED] text-[#0F1111] transition-colors"
              >
                {t('Core only (14)', 'Core فقط (14)')}
              </button>
              <button
                type="button"
                onClick={selectAllReasons}
                className="h-8 px-2.5 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] transition-colors"
              >
                {t('Select All', 'تحديد الكل')}
              </button>
              <button
                type="button"
                onClick={deselectAllReasons}
                className="h-8 px-2.5 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#565959] transition-colors"
              >
                {t('Clear All', 'إلغاء الكل')}
              </button>
            </div>
          </div>

          {/* Search & Unknown Reasons Banner */}
          <div className="p-4 border-b border-[#EAEDED] space-y-3 bg-[#F7F8F8]">
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#565959] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={reasonQuery}
                onChange={(e) => setReasonQuery(e.target.value)}
                placeholder={t('Search reasons...', 'بحث في قائمة الأسباب...')}
                className="w-full h-9 ps-9 pe-3 text-sm bg-white border border-[#888C8C] rounded text-[#0F1111] placeholder:text-[#767676]"
              />
            </div>

            {unknownReasons.length > 0 && (
              <div className="p-3 bg-[#FFF8E6] border border-[#F0C14B] rounded text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2 text-[#0F1111]">
                  <AlertCircle className="w-4 h-4 text-[#C45500] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">
                      {t(
                        `Detected ${unknownReasons.length} new reason(s) in imported files:`,
                        `تم اكتشاف ${unknownReasons.length} سبب جديد في الملفات المستوردة غير مدرج في القائمة:`,
                      )}
                    </div>
                    <div className="font-mono text-[#565959] mt-0.5" dir="ltr">
                      {unknownReasons.join(' · ')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={addAllUnknownReasons}
                  className="h-8 px-3 rounded bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  {t('Add & Enable All', 'إضافة وتفعيل الكل')}
                </button>
              </div>
            )}
          </div>

          {/* Checkbox Grid */}
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 max-h-[460px] overflow-y-auto">
            {filteredReasons.map((reason) => {
              const norm = normalizeReason(reason);
              const checked = enabledNormSet.has(norm);
              const isCore = CORE_REASON_SET.has(norm);
              const isCustom = customNormSet.has(norm);

              return (
                <div
                  key={reason}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-[#F7F8F8]"
                >
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleReason(reason)}
                      className="w-4 h-4 accent-[#232F3E] shrink-0"
                    />
                    <span
                      className={`text-[13px] truncate ${
                        checked ? 'text-[#0F1111] font-medium' : 'text-[#565959]'
                      }`}
                      dir="ltr"
                      title={reason}
                    >
                      {reason}
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isCore && <span className="text-[11px] font-mono text-[#067D62]">Core</span>}
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomReason(reason)}
                        aria-label={t(`Remove ${reason}`, `حذف ${reason}`)}
                        className="p-0.5 text-[#565959] hover:text-[#B12704]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredReasons.length === 0 && (
              <p className="col-span-full py-6 text-center text-sm text-[#565959]">
                {t('No reasons match your search.', 'لا توجد أسباب مطابقة للبحث.')}
              </p>
            )}
          </div>

          {/* Add Custom Reason */}
          <form
            onSubmit={handleAddCustomReason}
            className="px-4 py-3 bg-[#F7F8F8] border-t border-[#D5D9D9] flex items-center gap-2"
          >
            <input
              type="text"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              placeholder={t(
                'Add custom reason (e.g. item_damaged_in_transit)',
                'إضافة سبب مخصص (مثال: item_damaged_in_transit)',
              )}
              dir="ltr"
              className="flex-1 min-w-0 h-9 px-3 text-xs font-mono bg-white border border-[#888C8C] rounded text-[#0F1111] placeholder:text-[#767676]"
            />
            <button
              type="submit"
              className="h-9 px-3.5 rounded bg-[#232F3E] hover:bg-[#37475A] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {t('Add Reason', 'إضافة سبب')}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
