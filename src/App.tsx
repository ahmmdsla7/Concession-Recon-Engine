import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmModal } from './components/ConfirmModal';
import { ControlStep } from './components/ControlStep';
import { Header, type ClearAction } from './components/Header';
import { ImportStep } from './components/ImportStep';
import { ResultsStep } from './components/ResultsStep';
import { SnapshotModal } from './components/SnapshotModal';
import { SummaryModal } from './components/SummaryModal';
import {
  createDefaultConfig,
  createEmptyRawConcession,
  createEmptyRawOutbound,
  DEFAULT_BRANCH,
  normalizeBranchCode,
} from './constants';
import { useI18n } from './i18n';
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
  ReconSummary,
  StepId,
} from './types';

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
  const [activeStep, setActiveStep] = useState<StepId>('import');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; message: string } | null>(null);
  const [missingOnly, setMissingOnly] = useState(false);
  const [summaryModal, setSummaryModal] = useState<ReconSummary | null>(null);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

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
              : t('Failed to load locally saved data.', 'تعذر تحميل البيانات المحفوظة محلياً.'),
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
        showToast('error', t(`Failed to switch to branch ${target}.`, `تعذر تبديل الفرع إلى ${target}.`));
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
      showToast('success', t(`Branch ${code} created and activated.`, `تم إنشاء الفرع ${code} وتفعيله.`));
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

  const runImportPayloads = useCallback(
    async (payloads: FilePayload[], rejectedNames: string[] = []) => {
      if (payloads.length === 0) {
        if (rejectedNames.length > 0) {
          setWarnings([
            t(
              `Skipped unsupported files (allowed: .xlsx, .xls, .csv): ${rejectedNames.join(', ')}`,
              `تم تجاهل ملفات بصيغة غير مدعومة (المسموح: .xlsx, .xls, .csv): ${rejectedNames.join(', ')}`,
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
        message: t('Preparing files for parsing...', 'تجهيز الملفات للتحليل...'),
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
        if (res.concessionStats) parts.push(`Concession: +${res.concessionStats.kept}`);
        if (res.outboundStats) parts.push(`Outbound: +${res.outboundStats.kept}`);
        showToast(
          'success',
          t(`Import completed (${parts.join(' · ')})`, `تم الاستيراد بنجاح (${parts.join(' · ')})`),
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : t('Failed to parse selected files.', 'فشل تحليل الملفات المحددة.'),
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

  const handleLoadSampleData = useCallback(async () => {
    const payloads = createSampleFilePayloads(branchState.branch);
    await runImportPayloads(payloads);
  }, [branchState.branch, runImportPayloads]);

  const handleRunRecon = useCallback(async () => {
    if (busy || branchState.rawConcession.rows.length === 0) return;
    setActiveStep('results');
    setBusy(true);
    setProgress({
      percent: 5,
      message: t('Starting daily reconciliation...', 'بدء عملية المطابقة اليومية...'),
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
      setSummaryModal(output.summary);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : t('Reconciliation failed.', 'فشل تشغيل المطابقة.'),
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
        showToast('success', t(`Cleared outputs for ${branch}.`, `تم مسح نتائج الفرع ${branch}.`));
      } else if (action === 'raw') {
        await clearBranchRaw(branch);
        setBranchState((prev) => ({
          ...prev,
          rawConcession: createEmptyRawConcession(),
          rawOutbound: createEmptyRawOutbound(),
        }));
        setWarnings([]);
        showToast('success', t(`Cleared raw data for ${branch}.`, `تم مسح البيانات الخام للفرع ${branch}.`));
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
        showToast(
          'success',
          t(
            `Cleared all raw & output data for ${branch} (settings kept).`,
            `تم مسح كافة بيانات الفرع ${branch} (مع الإبقاء على الإعدادات).`,
          ),
        );
      }
    } catch {
      showToast('error', t('Failed to clear data.', 'تعذر تنفيذ عملية المسح.'));
    }
  }, [branchState.branch, pendingClear, showToast, t]);

  const handleConfirmResetDefaults = useCallback(() => {
    setConfirmResetOpen(false);
    const defaults = createDefaultConfig();
    handleUpdateConfig(defaults);
    showToast(
      'success',
      t(
        'Reset settings to defaults (14 Core reasons enabled).',
        'تمت إعادة الإعدادات إلى القيم الافتراضية (14 سبباً أساسياً).',
      ),
    );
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
      showToast(
        'success',
        t(
          `Imported backup snapshot into branch ${targetBranch}.`,
          `تم استيراد النسخة الاحتياطية إلى الفرع ${targetBranch}.`,
        ),
      );
    },
    [branchState.branch, branches, showToast, t],
  );

  const clearModalMeta: Record<ClearAction, { title: string; desc: string; label: string }> = {
    output: {
      title: t('Clear Output', 'مسح النتائج (Clear Output)'),
      desc: t(
        `Removes Ready_Validation and Ready_Builder outputs for branch ${branchState.branch} only. Raw imports and settings are kept.`,
        `سيتم حذف جدولي Ready_Validation و Ready_Builder للفرع ${branchState.branch} فقط، مع بقاء البيانات الخام والإعدادات.`,
      ),
      label: t('Clear Output', 'مسح النتائج'),
    },
    raw: {
      title: t('Clear Raw', 'مسح البيانات الخام (Clear Raw)'),
      desc: t(
        `Removes all imported Concession and Outbound rows and import history for branch ${branchState.branch}. Last outputs are kept.`,
        `سيتم حذف جميع صفوف Concession و Outbound المستوردة للفرع ${branchState.branch} وسجل الاستيراد، مع بقاء آخر نتائج محفوظة.`,
      ),
      label: t('Clear Raw', 'مسح الخام'),
    },
    all: {
      title: t('Clear All', 'مسح كافة البيانات (Clear All)'),
      desc: t(
        `Permanently removes all raw imports and outputs for branch ${branchState.branch}. Reason settings are kept.`,
        `سيتم حذف البيانات الخام وجميع النتائج المحفوظة للفرع ${branchState.branch} نهائياً (تبقى إعدادات الأسباب كما هي).`,
      ),
      label: t('Clear All', 'مسح الكل'),
    },
  };

  const totalRawCount =
    branchState.rawConcession.rows.length + branchState.rawOutbound.rows.length;

  return (
    <div className="min-h-screen flex flex-col bg-[#EAEDED] text-[#0F1111]">
      <Header
        branches={branches}
        activeBranch={branchState.branch}
        onSelectBranch={handleSelectBranch}
        onAddBranch={handleAddBranch}
        activeStep={activeStep}
        onSelectStep={setActiveStep}
        rawCount={totalRawCount}
        enabledReasonsCount={branchState.config.enabledReasons.length}
        outputCount={branchState.output ? branchState.output.summary.totalUniqueOrders : null}
        onOpenSnapshot={() => setSnapshotOpen(true)}
        onRequestClear={setPendingClear}
        busy={busy}
      />

      {/* Notification Banner */}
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
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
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
              aria-label={t('Dismiss notification', 'إغلاق الإشعار')}
              className="p-0.5 hover:opacity-75"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {hydrating ? (
          <div className="bg-white border border-[#D5D9D9] rounded-md p-8 space-y-4">
            <div className="h-6 w-64 bg-[#EAEDED] rounded animate-pulse" />
            <div className="h-36 w-full bg-[#F7F8F8] rounded animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="h-44 bg-[#F7F8F8] rounded animate-pulse" />
              <div className="h-44 bg-[#F7F8F8] rounded animate-pulse" />
            </div>
          </div>
        ) : activeStep === 'import' ? (
          <ImportStep
            branch={branchState.branch}
            daysPickerLimit={branchState.config.daysPickerLimit}
            rawConcession={branchState.rawConcession}
            rawOutbound={branchState.rawOutbound}
            warnings={warnings}
            busy={busy}
            progress={progress}
            onImportFiles={handleImportFiles}
            onLoadSampleData={handleLoadSampleData}
            onDownloadSamples={() => downloadSampleFixtures(branchState.branch)}
            onProceed={() => setActiveStep('control')}
            onDismissWarnings={() => setWarnings([])}
          />
        ) : activeStep === 'control' ? (
          <ControlStep
            branch={branchState.branch}
            config={branchState.config}
            rawConcessions={branchState.rawConcession.rows}
            rawOutboundCount={branchState.rawOutbound.rows.length}
            busy={busy}
            onUpdateConfig={handleUpdateConfig}
            onResetDefaults={() => setConfirmResetOpen(true)}
            onRunRecon={handleRunRecon}
            onGoImport={() => setActiveStep('import')}
          />
        ) : (
          <ResultsStep
            branch={branchState.branch}
            output={branchState.output}
            hasRawConcession={branchState.rawConcession.rows.length > 0}
            copyWithHeaders={branchState.config.copyWithHeaders}
            missingOnly={missingOnly}
            busy={busy}
            progress={progress}
            onChangeCopyWithHeaders={(val) =>
              handleUpdateConfig({ ...branchState.config, copyWithHeaders: val })
            }
            onChangeMissingOnly={setMissingOnly}
            onRunRecon={handleRunRecon}
            onGoImport={() => setActiveStep('import')}
          />
        )}
      </main>

      {/* Modals */}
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
        title={t('Reset to Defaults', 'إعادة الإعدادات للافتراضي (Reset to Defaults)')}
        description={t(
          'Resets SORT_DESCENDING to false, PICK_OFFSET_SECONDS to 10, DAYS_PICKER_LIMIT to 7, and enables only the 14 Core concession reasons.',
          'سيتم إرجاع SORT_DESCENDING إلى false، و PICK_OFFSET_SECONDS إلى 10، و DAYS_PICKER_LIMIT إلى 7، وتفعيل الأسباب الأساسية الـ 14 فقط.',
        )}
        confirmLabel={t('Reset to Defaults', 'إعادة للافتراضي')}
        onConfirm={handleConfirmResetDefaults}
        onCancel={() => setConfirmResetOpen(false)}
      />

      <SummaryModal
        summary={summaryModal}
        onClose={() => setSummaryModal(null)}
        onViewMissingOnly={() => {
          setMissingOnly(true);
          setSummaryModal(null);
        }}
      />

      <SnapshotModal
        open={snapshotOpen}
        branchState={branchState}
        onClose={() => setSnapshotOpen(false)}
        onImportSnapshot={handleImportSnapshot}
      />
    </div>
  );
}

export default App;
