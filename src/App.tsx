import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Play,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmModal } from './components/ConfirmModal';
import { Header } from './components/Header';
import { ResultsStep } from './components/ResultsStep';
import { SettingsModal } from './components/SettingsModal';
import {
  ALL_REASONS,
  createDefaultConfig,
  createEmptyRawConcession,
  createEmptyRawOutbound,
  DEFAULT_BRANCH,
  normalizeBranchCode,
} from './constants';
import { useI18n } from './i18n';
import { detectUnknownReasons, extractLatestDays } from './lib/parsers';
import { createSampleFilePayloads, downloadSampleFixtures } from './lib/sampleData';
import {
  clearBranchAll,
  clearBranchOutput,
  clearBranchRaw,
  loadAppMeta,
  loadBranchState,
  saveAppMeta,
  saveBranchConfig,
  saveBranchOutput,
  saveBranchRawConcession,
  saveBranchRawOutbound,
  saveFullBranchState,
} from './lib/storage';
import { reconWorker } from './lib/workerClient';
import type {
  BranchConfig,
  BranchSnapshot,
  BranchState,
  FilePayload,
  ImportLogEntry,
} from './types';

type ClearAction = 'output' | 'raw' | 'all';

const ALLOWED_EXT = /\.(xlsx|xls|csv)$/i;

function makeInitialState(branch: string): BranchState {
  return {
    branch,
    config: createDefaultConfig(),
    rawConcession: createEmptyRawConcession(),
    rawOutbound: createEmptyRawOutbound(),
    output: null,
  };
}

interface ToastState {
  kind: 'success' | 'error';
  text: string;
}

export function App() {
  const { t } = useI18n();
  const [hydrating, setHydrating] = useState(true);
  const [branches, setBranches] = useState<string[]>([DEFAULT_BRANCH]);
  const [branchState, setBranchState] = useState<BranchState>(() =>
    makeInitialState(DEFAULT_BRANCH),
  );
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; message: string } | null>(null);
  const [missingOnly, setMissingOnly] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [clearMenuOpen, setClearMenuOpen] = useState(false);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (clearRef.current && !clearRef.current.contains(e.target as Node)) {
        setClearMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // Initial IndexedDB hydration
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const meta = await loadAppMeta();
        const state = await loadBranchState(meta.activeBranch);
        if (!cancelled) {
          setBranches(meta.branches);
          setBranchState(state);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(
            'error',
            err instanceof Error
              ? err.message
              : t('Failed to load locally saved data.', 'تعذر تحميل البيانات المحفوظة.'),
          );
        }
      } finally {
        if (!cancelled) setHydrating(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [showToast, t]);

  const availableDays = useMemo(
    () =>
      extractLatestDays(
        branchState.rawConcession.rows,
        branchState.branch,
        branchState.config.daysPickerLimit,
      ),
    [branchState.rawConcession.rows, branchState.branch, branchState.config.daysPickerLimit],
  );

  const unknownReasons = useMemo(
    () =>
      detectUnknownReasons(branchState.rawConcession.rows, [
        ...ALL_REASONS,
        ...branchState.config.customReasons,
      ]),
    [branchState.rawConcession.rows, branchState.config.customReasons],
  );

  const handleSelectBranch = useCallback(
    async (code: string) => {
      const target = normalizeBranchCode(code);
      if (target === branchState.branch || busy) return;
      try {
        const nextState = await loadBranchState(target);
        setBranchState(nextState);
        setWarnings([]);
        setMissingOnly(false);
        await saveAppMeta({ branches, activeBranch: target });
      } catch {
        showToast('error', t(`Failed to switch to ${target}.`, `تعذر التبديل إلى ${target}.`));
      }
    },
    [branchState.branch, branches, busy, showToast, t],
  );

  const handleAddBranch = useCallback(
    (rawCode: string): string | null => {
      const code = normalizeBranchCode(rawCode);
      if (branches.includes(code)) {
        void handleSelectBranch(code);
        return null;
      }
      const nextBranches = [...branches, code];
      setBranches(nextBranches);
      const nextState = makeInitialState(code);
      setBranchState(nextState);
      setWarnings([]);
      setMissingOnly(false);
      void Promise.all([
        saveAppMeta({ branches: nextBranches, activeBranch: code }),
        saveFullBranchState(nextState),
      ]);
      showToast('success', t(`Added branch ${code}.`, `تمت إضافة الفرع ${code}.`));
      return null;
    },
    [branches, handleSelectBranch, showToast, t],
  );

  const handleUpdateConfig = useCallback(
    (nextConfig: BranchConfig) => {
      setBranchState((prev) => ({ ...prev, config: nextConfig }));
      void saveBranchConfig(branchState.branch, nextConfig);
    },
    [branchState.branch],
  );

  const toggleDay = useCallback(
    (iso: string) => {
      const cfg = branchState.config;
      if (cfg.selectedDaysMode === 'ALL') {
        handleUpdateConfig({ ...cfg, selectedDaysMode: 'CUSTOM', selectedDays: [iso] });
        return;
      }
      const exists = cfg.selectedDays.includes(iso);
      const next = exists
        ? cfg.selectedDays.filter((d) => d !== iso)
        : [...cfg.selectedDays, iso];
      handleUpdateConfig({
        ...cfg,
        selectedDaysMode: next.length === 0 ? 'ALL' : 'CUSTOM',
        selectedDays: next,
      });
    },
    [branchState.config, handleUpdateConfig],
  );

  const runImportPayloads = useCallback(
    async (payloads: FilePayload[], rejectedNames: string[] = []) => {
      if (payloads.length === 0) {
        if (rejectedNames.length > 0) {
          setWarnings([
            t(
              `Skipped unsupported files: ${rejectedNames.join(', ')}`,
              `تم تجاهل ملفات غير مدعومة: ${rejectedNames.join(', ')}`,
            ),
          ]);
        }
        return;
      }

      setBusy(true);
      setWarnings(
        rejectedNames.length > 0
          ? [
              t(
                `Skipped unsupported files: ${rejectedNames.join(', ')}`,
                `تم تجاهل ملفات غير مدعومة: ${rejectedNames.join(', ')}`,
              ),
            ]
          : [],
      );
      setProgress({
        percent: 5,
        message: t('Reading files...', 'قراءة الملفات...'),
      });

      try {
        const res = await reconWorker.importFiles(
          {
            branch: branchState.branch,
            daysPickerLimit: branchState.config.daysPickerLimit,
            files: payloads,
            existingConcessions: branchState.rawConcession.rows,
            existingOutbounds: branchState.rawOutbound.rows,
            existingOutboundHeaders: branchState.rawOutbound.canonicalHeaders,
          },
          (percent, message) => setProgress({ percent, message }),
        );

        const nowIso = new Date().toISOString();
        let nextConcession = branchState.rawConcession;
        let nextOutbound = branchState.rawOutbound;

        if (res.concessionStats) {
          const entry: ImportLogEntry = {
            id: `c_${Date.now()}`,
            kind: 'concession',
            fileNames: res.concessionFiles,
            importedAt: nowIso,
            stats: res.concessionStats,
          };
          nextConcession = {
            rows: res.concessions,
            statsHistory: [entry, ...branchState.rawConcession.statsHistory].slice(0, 25),
            updatedAt: nowIso,
          };
          await saveBranchRawConcession(branchState.branch, nextConcession);
        }

        if (res.outboundStats) {
          const entry: ImportLogEntry = {
            id: `o_${Date.now()}`,
            kind: 'outbound',
            fileNames: res.outboundFiles,
            importedAt: nowIso,
            stats: res.outboundStats,
          };
          nextOutbound = {
            rows: res.outbounds,
            canonicalHeaders: res.outboundHeaders,
            statsHistory: [entry, ...branchState.rawOutbound.statsHistory].slice(0, 25),
            updatedAt: nowIso,
          };
          await saveBranchRawOutbound(branchState.branch, nextOutbound);
        }

        setBranchState((prev) => ({
          ...prev,
          rawConcession: nextConcession,
          rawOutbound: nextOutbound,
        }));

        if (res.warnings.length > 0) {
          setWarnings((prev) => [...prev, ...res.warnings]);
        }

        const parts: string[] = [];
        if (res.concessionStats) parts.push(`Concession +${res.concessionStats.kept}`);
        if (res.outboundStats) parts.push(`Outbound +${res.outboundStats.kept}`);
        showToast('success', t(`Imported (${parts.join(' · ')})`, `تم الاستيراد (${parts.join(' · ')})`));
      } catch (err) {
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : t('Failed to read files.', 'فشل قراءة الملفات.'),
        );
      } finally {
        setBusy(false);
        setProgress(null);
      }
    },
    [branchState, showToast, t],
  );

  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      const valid: File[] = [];
      const rejected: string[] = [];
      for (const f of files) {
        if (ALLOWED_EXT.test(f.name)) valid.push(f);
        else rejected.push(f.name);
      }
      const payloads: FilePayload[] = await Promise.all(
        valid.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() })),
      );
      await runImportPayloads(payloads, rejected);
    },
    [runImportPayloads],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (busy || !e.dataTransfer.files.length) return;
      void handleImportFiles(e.dataTransfer.files);
    },
    [busy, handleImportFiles],
  );

  const handleRunRecon = useCallback(async () => {
    if (busy || branchState.rawConcession.rows.length === 0) return;
    setBusy(true);
    setProgress({
      percent: 5,
      message: t('Matching orders...', 'مطابقة الطلبات...'),
    });

    try {
      const output = await reconWorker.reconcile(
        {
          branch: branchState.branch,
          config: branchState.config,
          concessions: branchState.rawConcession.rows,
          outbounds: branchState.rawOutbound.rows,
        },
        (percent, message) => setProgress({ percent, message }),
      );
      await saveBranchOutput(branchState.branch, output);
      setBranchState((prev) => ({ ...prev, output }));
      setMissingOnly(false);
      const { totalUniqueOrders, matchedOutbound, missingOutbound } = output.summary;
      showToast(
        'success',
        t(
          `Done: ${totalUniqueOrders} orders · ${matchedOutbound} matched · ${missingOutbound} missing`,
          `تم: ${totalUniqueOrders} طلب · ${matchedOutbound} مطابق · ${missingOutbound} مفقود`,
        ),
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : t('Reconciliation failed.', 'فشلت المطابقة.'),
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [branchState, busy, showToast, t]);

  const handleConfirmClear = useCallback(async () => {
    if (!pendingClear) return;
    const action = pendingClear;
    setPendingClear(null);
    const branch = branchState.branch;

    try {
      if (action === 'output') {
        await clearBranchOutput(branch);
        setBranchState((prev) => ({ ...prev, output: null }));
        showToast('success', t(`Cleared results for ${branch}.`, `تم مسح نتائج ${branch}.`));
      } else if (action === 'raw') {
        await clearBranchRaw(branch);
        setBranchState((prev) => ({
          ...prev,
          rawConcession: createEmptyRawConcession(),
          rawOutbound: createEmptyRawOutbound(),
        }));
        setWarnings([]);
        showToast('success', t(`Cleared uploaded files for ${branch}.`, `تم مسح ملفات ${branch}.`));
      } else {
        await clearBranchAll(branch);
        setBranchState((prev) => ({
          ...prev,
          rawConcession: createEmptyRawConcession(),
          rawOutbound: createEmptyRawOutbound(),
          output: null,
        }));
        setWarnings([]);
        setMissingOnly(false);
        showToast('success', t(`Cleared all data for ${branch}.`, `تم مسح كل بيانات ${branch}.`));
      }
    } catch {
      showToast('error', t('Failed to clear data.', 'تعذر المسح.'));
    }
  }, [branchState.branch, pendingClear, showToast, t]);

  const handleConfirmResetDefaults = useCallback(() => {
    setConfirmResetOpen(false);
    handleUpdateConfig(createDefaultConfig());
    showToast('success', t('Settings reset to defaults.', 'تمت إعادة الإعدادات للافتراضي.'));
  }, [handleUpdateConfig, showToast, t]);

  const handleImportSnapshot = useCallback(
    async (snapshot: BranchSnapshot, target: 'active' | 'snapshot-branch') => {
      const targetBranch = target === 'active' ? branchState.branch : snapshot.branch;
      const nextState: BranchState = {
        branch: targetBranch,
        config: snapshot.config,
        rawConcession: snapshot.rawConcession,
        rawOutbound: snapshot.rawOutbound,
        output: snapshot.output,
      };
      const nextBranches = branches.includes(targetBranch)
        ? branches
        : [...branches, targetBranch];
      await Promise.all([
        saveFullBranchState(nextState),
        saveAppMeta({ branches: nextBranches, activeBranch: targetBranch }),
      ]);
      setBranches(nextBranches);
      setBranchState(nextState);
      setWarnings([]);
      setMissingOnly(false);
      showToast('success', t(`Loaded backup into ${targetBranch}.`, `تم استيراد النسخة إلى ${targetBranch}.`));
    },
    [branchState.branch, branches, showToast, t],
  );

  const clearModalMeta: Record<ClearAction, { title: string; desc: string; label: string }> = {
    output: {
      title: t('Clear results', 'مسح النتائج'),
      desc: t(
        `Removes Ready_Builder and Ready_Validation results for ${branchState.branch}.`,
        `سيتم حذف نتائج ${branchState.branch} فقط.`,
      ),
      label: t('Clear results', 'مسح النتائج'),
    },
    raw: {
      title: t('Clear uploaded files', 'مسح الملفات المرفوعة'),
      desc: t(
        `Removes imported Concession and Outbound rows for ${branchState.branch}.`,
        `سيتم حذف البيانات الخام للفرع ${branchState.branch}.`,
      ),
      label: t('Clear files', 'مسح الملفات'),
    },
    all: {
      title: t('Clear all branch data', 'مسح جميع بيانات الفرع'),
      desc: t(
        `Removes all uploaded files and results for ${branchState.branch}. Settings stay saved.`,
        `سيتم حذف الملفات والنتائج للفرع ${branchState.branch}. تبقى الإعدادات محفوظة.`,
      ),
      label: t('Clear all', 'مسح الكل'),
    },
  };

  const concCount = branchState.rawConcession.rows.length;
  const outCount = branchState.rawOutbound.rows.length;
  const hasAnyData = concCount > 0 || outCount > 0 || branchState.output !== null;

  return (
    <div className="min-h-screen flex flex-col bg-[#EAEDED] text-[#0F1111]">
      <Header
        branches={branches}
        activeBranch={branchState.branch}
        onSelectBranch={handleSelectBranch}
        onAddBranch={handleAddBranch}
        busy={busy}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`border-b text-xs sm:text-sm ${
            toast.kind === 'error'
              ? 'bg-[#FFF5F5] border-[#F5C2C7] text-[#B12704]'
              : 'bg-[#F0FAF7] border-[#B7E1D4] text-[#067D62]'
          }`}
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              {toast.kind === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label={t('Dismiss', 'إغلاق')}
              className="p-0.5 hover:opacity-75"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Single-Page Workspace */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {hydrating ? (
          <div className="bg-white border border-[#D5D9D9] rounded-md p-6 space-y-3">
            <div className="h-12 bg-[#F7F8F8] rounded animate-pulse" />
            <div className="h-64 bg-[#F7F8F8] rounded animate-pulse" />
          </div>
        ) : (
          <>
            {/* Unified Upload + Days + Run Card */}
            <section
              className={`bg-white border rounded-md transition-colors ${
                dragOver ? 'border-[#FF9900] bg-[#FFFDF5]' : 'border-[#D5D9D9]'
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
            >
              {/* Upload Row */}
              <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => {
                      if (e.target.files?.length) void handleImportFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-3.5 rounded bg-white border border-[#D5D9D9] hover:bg-[#F7F8F8] text-[#0F1111] text-xs sm:text-[13px] font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4 text-[#565959]" aria-hidden="true" />
                    <span>{t('Upload files', 'رفع ملفات')}</span>
                  </button>

                  {concCount === 0 && outCount === 0 ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#565959]">
                      <span>{t('Drop .xlsx, .xls, or .csv here', 'اسحب ملفات .xlsx أو .xls أو .csv هنا')}</span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runImportPayloads(createSampleFilePayloads(branchState.branch))}
                        className="text-[#007185] hover:text-[#C7511F] hover:underline font-medium"
                      >
                        {t('Load sample', 'تحميل بيانات تجريبية')}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#565959]">
                      <span>
                        Concession:{' '}
                        <strong className="text-[#0F1111] tabular-nums">{concCount}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Outbound:{' '}
                        <strong className="text-[#0F1111] tabular-nums">{outCount}</strong>
                      </span>
                    </div>
                  )}
                </div>

                {/* Right Utility: Settings + Clear */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="h-8 px-2.5 rounded hover:bg-[#F0F2F2] text-[#565959] hover:text-[#0F1111] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('Settings', 'الإعدادات')}</span>
                  </button>

                  {hasAnyData && (
                    <div className="relative" ref={clearRef}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setClearMenuOpen((v) => !v)}
                        aria-expanded={clearMenuOpen}
                        className="h-8 px-2.5 rounded hover:bg-[#F0F2F2] text-[#565959] hover:text-[#B12704] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('Clear', 'مسح')}</span>
                        <ChevronDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                      {clearMenuOpen && (
                        <div className="absolute end-0 mt-1.5 w-44 bg-white border border-[#D5D9D9] rounded-md shadow-lg py-1 z-30 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setClearMenuOpen(false);
                              setPendingClear('output');
                            }}
                            className="w-full px-3 py-2 text-start hover:bg-[#F7F8F8] text-[#0F1111]"
                          >
                            {t('Clear results', 'مسح النتائج')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClearMenuOpen(false);
                              setPendingClear('raw');
                            }}
                            className="w-full px-3 py-2 text-start hover:bg-[#F7F8F8] text-[#0F1111]"
                          >
                            {t('Clear files', 'مسح الملفات')}
                          </button>
                          <div className="my-1 border-t border-[#EAEDED]" />
                          <button
                            type="button"
                            onClick={() => {
                              setClearMenuOpen(false);
                              setPendingClear('all');
                            }}
                            className="w-full px-3 py-2 text-start hover:bg-[#FFF5F5] text-[#B12704] font-medium"
                          >
                            {t('Clear all', 'مسح الكل')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Progress Bar (only while busy) */}
              {progress && (
                <div className="px-4 pb-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#565959]">
                    <span>{progress.message}</span>
                    <span className="tabular-nums">{progress.percent}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-[#EAEDED] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#FF9900] transition-all duration-200"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Warnings / Unknown Reasons (only when present) */}
              {(warnings.length > 0 || unknownReasons.length > 0) && (
                <div className="px-4 py-2 bg-[#FFF8EB] border-t border-[#F0D194] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7A4F01]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {warnings.map((w, i) => (
                      <span key={i}>{w}</span>
                    ))}
                    {unknownReasons.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        className="underline font-medium hover:text-[#0F1111]"
                      >
                        {t(
                          `${unknownReasons.length} new reason(s) found — review in Settings`,
                          `${unknownReasons.length} سبب جديد — مراجعة في الإعدادات`,
                        )}
                      </button>
                    )}
                  </div>
                  {warnings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setWarnings([])}
                      aria-label={t('Dismiss warnings', 'إغلاق التحذيرات')}
                      className="p-0.5 hover:opacity-75"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Days & Run Row */}
              <div className="px-4 py-3 bg-[#FAFAFA] border-t border-[#EAEDED] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-xs font-medium text-[#565959] me-1">
                    {t('Days:', 'الأيام:')}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateConfig({
                        ...branchState.config,
                        selectedDaysMode: 'ALL',
                        selectedDays: [],
                      })
                    }
                    className={`h-7 px-2.5 text-xs rounded border transition-colors whitespace-nowrap ${
                      branchState.config.selectedDaysMode === 'ALL'
                        ? 'bg-[#232F3E] text-white border-[#232F3E] font-medium'
                        : 'bg-white text-[#0F1111] border-[#D5D9D9] hover:bg-[#F0F2F2]'
                    }`}
                  >
                    {t('ALL', 'الكل')}
                  </button>

                  {availableDays.map((day) => {
                    const active =
                      branchState.config.selectedDaysMode === 'CUSTOM' &&
                      branchState.config.selectedDays.includes(day.iso);
                    return (
                      <button
                        key={day.iso}
                        type="button"
                        onClick={() => toggleDay(day.iso)}
                        title={`${day.display} (${day.count})`}
                        className={`h-7 px-2.5 text-xs rounded border transition-colors whitespace-nowrap tabular-nums ${
                          active
                            ? 'bg-[#FFF7E6] text-[#0F1111] border-[#FF9900] font-semibold'
                            : 'bg-white text-[#0F1111] border-[#D5D9D9] hover:bg-[#F0F2F2]'
                        }`}
                        dir="ltr"
                      >
                        {day.display.slice(0, 6)}
                      </button>
                    );
                  })}

                  {availableDays.length === 0 && (
                    <span className="text-xs text-[#888C8C]">
                      {t('Upload a Concession file to pick days', 'ارفع ملف Concession لاختيار الأيام')}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy || concCount === 0}
                  onClick={handleRunRecon}
                  className="h-9 px-5 rounded bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>{t('Run', 'تشغيل')}</span>
                </button>
              </div>
            </section>

            {/* Results */}
            <ResultsStep
              branch={branchState.branch}
              output={branchState.output}
              copyWithHeaders={branchState.config.copyWithHeaders}
              missingOnly={missingOnly}
              onChangeMissingOnly={setMissingOnly}
            />
          </>
        )}
      </main>

      {/* Modals */}
      <SettingsModal
        open={settingsOpen}
        branchState={branchState}
        onUpdateConfig={handleUpdateConfig}
        onResetDefaults={() => setConfirmResetOpen(true)}
        onDownloadSamples={() => downloadSampleFixtures(branchState.branch)}
        onImportSnapshot={handleImportSnapshot}
        onClose={() => setSettingsOpen(false)}
      />

      <ConfirmModal
        open={pendingClear !== null}
        title={pendingClear ? clearModalMeta[pendingClear].title : ''}
        description={pendingClear ? clearModalMeta[pendingClear].desc : ''}
        confirmLabel={pendingClear ? clearModalMeta[pendingClear].label : ''}
        destructive={pendingClear === 'all' || pendingClear === 'raw'}
        onConfirm={handleConfirmClear}
        onCancel={() => setPendingClear(null)}
      />

      <ConfirmModal
        open={confirmResetOpen}
        title={t('Reset to defaults', 'إعادة للافتراضي')}
        description={t(
          'Resets offset to 10s, days limit to 7, ascending sort, and enables the 14 Core reasons.',
          'سيتم إرجاع الإعدادات للقيم الافتراضية وتفعيل الأسباب الأساسية الـ 14 فقط.',
        )}
        confirmLabel={t('Reset', 'إعادة')}
        onConfirm={handleConfirmResetDefaults}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}

export default App;
