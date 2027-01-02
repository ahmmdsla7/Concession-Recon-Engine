import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  FileUp,
  FlaskConical,
  Play,
  PlayCircle,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessView } from './components/AccessView';
import { ConfirmModal } from './components/ConfirmModal';
import { Header, type AppView } from './components/Header';
import { ResultsStep } from './components/ResultsStep';
import { SettingsModal } from './components/SettingsModal';
import { StatsView, type CloudAuthInfo } from './components/StatsView';
import {
  ALL_REASONS,
  createDefaultConfig,
  createEmptyRawConcession,
  createEmptyRawOutbound,
  DEFAULT_BRANCH,
  normalizeBranchCode,
  normalizeReason,
} from './constants';
import { useI18n } from './i18n';
import { useSound } from './sound';
import {
  canUserAccessBranch,
  createSignedOutAccess,
  loadUserAccess,
  type UserAccessState,
} from './lib/access';
import {
  clearCloudBranchStats,
  deleteDeviceUploadDocs,
  listAllCloudBranchCodes,
  loadAdminDeviceUploadsForBranch,
  mergeStatsEntriesForView,
  migrateAllLegacyBranches,
  submitLocalUploadForAdmin,
  syncBranchStatsWithCloud,
  type AdminBranchDeviceUploads,
} from './lib/cloudStats';
import type { CopyActor } from './lib/copyGuard';
import { auth, signInWithGoogle, signOutGoogle, testConnection } from './lib/firebase';
import { detectUnknownReasons, extractLatestDays } from './lib/parsers';
import { createSampleFilePayloads, downloadSampleFixtures } from './lib/sampleData';
import {
  createEmptyBranchStats,
  mergeIntoStatsLedger,
  parseStatsHistoryFile,
  undoBatchFromStatsLedger,
} from './lib/stats';
import {
  clearAllWorkingData,
  clearBranchAll,
  clearBranchOutput,
  clearBranchRaw,
  clearBranchStats,
  loadAppMeta,
  loadBranchConfig,
  loadBranchState,
  loadBranchStats,
  saveAppMeta,
  saveBranchConfig,
  saveBranchStats,
  saveFullBranchState,
} from './lib/storage';
import { reconWorker } from './lib/workerClient';
import type {
  BranchConfig,
  BranchSnapshot,
  BranchState,
  BranchStatsStore,
  FileDetectionEntry,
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
    statsStore: createEmptyBranchStats(),
  };
}

interface ToastState {
  kind: 'success' | 'error';
  text: string;
}

export function App() {
  const { t } = useI18n();
  const { play: playSound } = useSound();
  const [hydrating, setHydrating] = useState(true);
  const [branches, setBranches] = useState<string[]>([DEFAULT_BRANCH]);
  const [branchState, setBranchState] = useState<BranchState>(() =>
    makeInitialState(DEFAULT_BRANCH),
  );
  const [activeView, setActiveView] = useState<AppView>('workspace');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [fileDetections, setFileDetections] = useState<FileDetectionEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; message: string } | null>(null);
  const [missingOnly, setMissingOnly] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [clearMenuOpen, setClearMenuOpen] = useState(false);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const [confirmClearStatsOpen, setConfirmClearStatsOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userAccess, setUserAccess] = useState<UserAccessState>(() => createSignedOutAccess());
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const [adminDeviceUploads, setAdminDeviceUploads] = useState<AdminBranchDeviceUploads | null>(null);
  const [deviceUploadsBusy, setDeviceUploadsBusy] = useState(false);
  const [confirmDiscardDevicesOpen, setConfirmDiscardDevicesOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearRef = useRef<HTMLDivElement>(null);
  const lastAutoSyncedKeyRef = useRef<string>('');

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  const cloudUserInfo: CloudAuthInfo | null = useMemo(() => {
    if (!firebaseUser) return null;
    return {
      uid: firebaseUser.uid,
      label: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Account',
    };
  }, [firebaseUser]);

  const copyActor: CopyActor = useMemo(() => {
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
        email: (firebaseUser.email || '').toLowerCase(),
      };
    }
    return {
      uid: 'local-browser',
      name: t('Local browser', 'هذا الجهاز'),
      email: '',
    };
  }, [firebaseUser, t]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (clearRef.current && !clearRef.current.contains(e.target as Node)) {
        setClearMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setClearMenuOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Initial IndexedDB hydration
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const meta = await loadAppMeta();
        // Load once first so any legacy raw rows seed branchStats before wiping temp caches
        const state = await loadBranchState(meta.activeBranch);
        await clearAllWorkingData();
        if (!cancelled) {
          setBranches(meta.branches);
          setBranchState({
            ...state,
            rawConcession: createEmptyRawConcession(),
            rawOutbound: createEmptyRawOutbound(),
            output: null,
          });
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
    void testConnection();
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        setUserAccess(createSignedOutAccess());
        setAuthReady(true);
        return;
      }
      setAuthReady(false);
      void loadUserAccess(user)
        .then((access) => {
          if (!cancelled) {
            setUserAccess(access);
            if (!access.isAdmin) {
              setActiveView((prev) => (prev === 'access' ? 'workspace' : prev));
            }
          }
        })
        .catch(() => {
          if (!cancelled) {
            setUserAccess({
              status: 'no_access',
              isAdmin: false,
              isActive: false,
              email: user.email ? user.email.toLowerCase() : null,
              allowedBranches: [],
            });
          }
        })
        .finally(() => {
          if (!cancelled) setAuthReady(true);
        });
    });
    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, [showToast, t]);

  const canAccessActiveBranch = useMemo(
    () => canUserAccessBranch(userAccess, branchState.branch),
    [userAccess, branchState.branch],
  );

  const runCloudSync = useCallback(
    async (
      branchCode: string,
      storeToSync: BranchStatsStore,
      options?: { silent?: boolean },
    ) => {
      if (!firebaseUser || !firebaseUser.emailVerified) return;
      if (!canUserAccessBranch(userAccess, branchCode)) return;
      setCloudSyncing(true);
      try {
        const res = await syncBranchStatsWithCloud(
          firebaseUser.uid,
          branchCode,
          storeToSync,
        );
        await saveBranchStats(branchCode, res.store);
        setBranchState((prev) =>
          prev.branch === branchCode ? { ...prev, statsStore: res.store } : prev,
        );
        if (!options?.silent) {
          const legacyNote =
            res.migratedFromLegacy > 0
              ? t(
                  ` · ${res.migratedFromLegacy} migrated`,
                  ` · ${res.migratedFromLegacy} تم نقله`,
                )
              : '';
          showToast(
            'success',
            t(
              `Synced ${branchCode}: ${res.totalCloudLines.toLocaleString()} lines (+${res.addedFromCloud} pulled, +${res.pushedToCloud} pushed)${legacyNote}`,
              `تمت مزامنة ${branchCode}: ${res.totalCloudLines.toLocaleString()} سطر (+${res.addedFromCloud} سُحب، +${res.pushedToCloud} رُفع)${legacyNote}`,
            ),
          );
        }
      } catch (err) {
        if (!options?.silent) {
          showToast(
            'error',
            err instanceof Error
              ? err.message
              : t('Cloud sync failed.', 'فشلت المزامنة السحابية.'),
          );
        }
      } finally {
        setCloudSyncing(false);
      }
    },
    [firebaseUser, userAccess, showToast, t],
  );

  // Auto-sync once per (user, branch) after hydration + auth + member access are ready
  useEffect(() => {
    if (hydrating || !authReady || !firebaseUser || !firebaseUser.emailVerified) return;
    if (!canUserAccessBranch(userAccess, branchState.branch)) return;
    const syncKey = `${firebaseUser.uid}|${branchState.branch}`;
    if (lastAutoSyncedKeyRef.current === syncKey) return;
    lastAutoSyncedKeyRef.current = syncKey;
    void runCloudSync(branchState.branch, branchState.statsStore, { silent: true });
  }, [authReady, branchState.branch, branchState.statsStore, firebaseUser, hydrating, runCloudSync, userAccess]);

  // Admin: automatically discover ALL branch codes stored in shared cloud or unsigned-in device uploads
  useEffect(() => {
    if (hydrating || !authReady || !userAccess.isAdmin || !firebaseUser?.emailVerified) return;
    let cancelled = false;
    void listAllCloudBranchCodes()
      .then((cloudCodes) => {
        if (cancelled || cloudCodes.length === 0) return;
        setBranches((prev) => {
          const merged = Array.from(new Set([...prev, ...cloudCodes])).sort((a, b) =>
            a.localeCompare(b),
          );
          if (merged.length === prev.length) return prev;
          void saveAppMeta({ branches: merged, activeBranch: branchState.branch });
          return merged;
        });
      })
      .catch(() => {
        // Best-effort branch discovery
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, branchState.branch, firebaseUser, hydrating, userAccess.isAdmin]);

  const refreshAdminDeviceUploads = useCallback(
    async (branchCode: string) => {
      if (!userAccess.isAdmin || !firebaseUser?.emailVerified) {
        setAdminDeviceUploads(null);
        return;
      }
      try {
        const res = await loadAdminDeviceUploadsForBranch(branchCode);
        setAdminDeviceUploads(res);
      } catch {
        setAdminDeviceUploads(null);
      }
    },
    [firebaseUser, userAccess.isAdmin],
  );

  // Admin: load unsigned-in/unassigned device uploads for the active branch
  useEffect(() => {
    if (hydrating || !authReady) return;
    if (!userAccess.isAdmin || !firebaseUser?.emailVerified) {
      setAdminDeviceUploads(null);
      return;
    }
    void refreshAdminDeviceUploads(branchState.branch);
  }, [authReady, branchState.branch, firebaseUser, hydrating, refreshAdminDeviceUploads, userAccess.isAdmin]);

  const activeAdminDeviceUploads = useMemo(() => {
    if (!userAccess.isAdmin || !adminDeviceUploads) return null;
    if (adminDeviceUploads.branchCode !== branchState.branch) return null;
    if (adminDeviceUploads.entries.length === 0) return null;
    return adminDeviceUploads;
  }, [adminDeviceUploads, branchState.branch, userAccess.isAdmin]);

  const displayedStatsStore = useMemo(() => {
    if (!activeAdminDeviceUploads) return branchState.statsStore;
    return mergeStatsEntriesForView(
      branchState.statsStore,
      activeAdminDeviceUploads.entries,
      branchState.branch,
    ).store;
  }, [activeAdminDeviceUploads, branchState.branch, branchState.statsStore]);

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
    async (
      payloads: FilePayload[],
      rejectedNames: string[] = [],
      autoRun = false,
    ) => {
      if (payloads.length === 0) {
        if (rejectedNames.length > 0) {
          setWarnings([
            t(
              `Skipped unsupported files: ${rejectedNames.join(', ')}`,
              `سيبنا ملفات بصيغة مش مدعومة: ${rejectedNames.join(', ')}`,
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
                `سيبنا ملفات بصيغة مش مدعومة: ${rejectedNames.join(', ')}`,
              ),
            ]
          : [],
      );
      setProgress({
        percent: 5,
        message: t('Reading files...', 'بنقرا الملفات...'),
      });

      try {
        const res = await reconWorker.importFiles(
          {
            branch: branchState.branch,
            daysPickerLimit: branchState.config.daysPickerLimit,
            files: payloads,
            existingConcessions: autoRun ? [] : branchState.rawConcession.rows,
            existingOutbounds: autoRun ? [] : branchState.rawOutbound.rows,
            existingOutboundHeaders: autoRun ? [] : branchState.rawOutbound.canonicalHeaders,
          },
          (percent, message) => setProgress({ percent, message }),
        );

        if (!autoRun && res.fileDetections.length > 0) {
          setFileDetections((prev) => [...res.fileDetections, ...prev].slice(0, 12));
        }

        const nowIso = new Date().toISOString();
        let nextConcession = branchState.rawConcession;
        let nextOutbound = branchState.rawOutbound;
        let nextStats = branchState.statsStore;
        let nextConfig = branchState.config;
        let nextBranches = branches;
        let statsAdded = 0;
        let statsDup = 0;
        let statsEnriched = 0;
        let newBranchesAdded: string[] = [];
        let newReasonsAdded: string[] = [];
        let routedBranchCount = 0;

        // Show clear bilingual rejection messages for rejected files (never block valid files)
        if (res.rejectedFiles.length > 0) {
          const rejMsgs = res.rejectedFiles.map((rf) =>
            t(rf.reasonEn || `Rejected "${rf.name}".`, rf.reasonAr || `اترفض الملف "${rf.name}".`),
          );
          setWarnings((prev) => [...prev, ...rejMsgs]);
        }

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

          // Phase 3: Auto-detect and persist new branches found in real Concession files (never samples)
          if (!autoRun) {
            const detectedNorm = Array.from(
              new Set(
                (res.detectedBranches ?? [])
                  .map(normalizeBranchCode)
                  .filter((b) => b && b.length >= 2 && b.length <= 12 && /^[A-Z0-9-]+$/.test(b)),
              ),
            );
            const unseenBranches = detectedNorm.filter((b) => !nextBranches.includes(b));
            if (unseenBranches.length > 0) {
              newBranchesAdded = unseenBranches;
              nextBranches = [...nextBranches, ...unseenBranches].sort((a, b) => a.localeCompare(b));
              setBranches(nextBranches);
              await saveAppMeta({ branches: nextBranches, activeBranch: branchState.branch });
            }

            // Phase 3: Route every Concession row to the stats store of its own branch (never mix)
            // and add any new reasons (disabled + marked "New") to the config of EVERY branch they appear in.
            const appendNewReasonsToBranch = async (
              targetBranch: string,
              rows: { concessionReason?: string }[],
            ): Promise<string[]> => {
              const baseCfg =
                targetBranch === branchState.branch
                  ? nextConfig
                  : await loadBranchConfig(targetBranch);
              const knownNorms = new Set(
                [...ALL_REASONS, ...baseCfg.customReasons, ...(baseCfg.hiddenReasons ?? [])].map(
                  normalizeReason,
                ),
              );
              const reasonMap = new Map<string, string>();
              for (const row of rows) {
                const rawReason = String(row.concessionReason ?? '').trim();
                if (!rawReason) continue;
                const norm = normalizeReason(rawReason);
                if (!norm || knownNorms.has(norm) || reasonMap.has(norm)) continue;
                reasonMap.set(norm, rawReason);
              }
              if (reasonMap.size === 0) return [];
              const added = Array.from(reasonMap.values());
              const existingNewNorms = new Set((baseCfg.newReasons ?? []).map(normalizeReason));
              const mergedNew = [
                ...(baseCfg.newReasons ?? []),
                ...added.filter((r) => !existingNewNorms.has(normalizeReason(r))),
              ];
              // Do NOT add to enabledReasons — new reasons start disabled and marked "New"!
              const updatedCfg: BranchConfig = {
                ...baseCfg,
                customReasons: [...baseCfg.customReasons, ...added],
                newReasons: mergedNew,
              };
              await saveBranchConfig(targetBranch, updatedCfg);
              if (targetBranch === branchState.branch) {
                nextConfig = updatedCfg;
              }
              return added;
            };

            const newReasonsGlobal = new Map<string, string>();
            const byBranchEntries = Object.entries(res.concessionStatsByBranch ?? {});
            if (byBranchEntries.length > 0) {
              for (const [rawCode, rows] of byBranchEntries) {
                const targetBranch = normalizeBranchCode(rawCode);
                if (!targetBranch || rows.length === 0) continue;
                routedBranchCount++;
                const baseStore =
                  targetBranch === branchState.branch
                    ? branchState.statsStore
                    : await loadBranchStats(targetBranch);
                const merged = mergeIntoStatsLedger(baseStore, rows, targetBranch, {
                  isSample: false,
                  fileName: res.concessionFiles.join(', '),
                  recordLog: true,
                });
                await saveBranchStats(targetBranch, merged.store);
                if (targetBranch === branchState.branch) {
                  nextStats = merged.store;
                  statsAdded = merged.added;
                  statsDup = merged.skippedDup;
                  statsEnriched = merged.enriched;
                }
                const addedHere = await appendNewReasonsToBranch(targetBranch, rows);
                for (const r of addedHere) {
                  const norm = normalizeReason(r);
                  if (!newReasonsGlobal.has(norm)) newReasonsGlobal.set(norm, r);
                }
                if (
                  firebaseUser &&
                  firebaseUser.emailVerified &&
                  canUserAccessBranch(userAccess, targetBranch)
                ) {
                  void runCloudSync(targetBranch, merged.store, { silent: true });
                } else {
                  void submitLocalUploadForAdmin(
                    targetBranch,
                    rows,
                    res.concessionFiles.join(', '),
                  );
                }
              }
            } else {
              const merged = mergeIntoStatsLedger(
                branchState.statsStore,
                res.concessionStatsRows,
                branchState.branch,
                {
                  isSample: false,
                  fileName: res.concessionFiles.join(', '),
                  recordLog: true,
                },
              );
              nextStats = merged.store;
              statsAdded = merged.added;
              statsDup = merged.skippedDup;
              statsEnriched = merged.enriched;
              await saveBranchStats(branchState.branch, nextStats);
              const addedHere = await appendNewReasonsToBranch(
                branchState.branch,
                res.concessionStatsRows,
              );
              for (const r of addedHere) {
                const norm = normalizeReason(r);
                if (!newReasonsGlobal.has(norm)) newReasonsGlobal.set(norm, r);
              }
              if (
                firebaseUser &&
                firebaseUser.emailVerified &&
                canUserAccessBranch(userAccess, branchState.branch)
              ) {
                void runCloudSync(branchState.branch, nextStats, { silent: true });
              } else {
                void submitLocalUploadForAdmin(
                  branchState.branch,
                  res.concessionStatsRows,
                  res.concessionFiles.join(', '),
                );
              }
            }

            if (newReasonsGlobal.size > 0) {
              newReasonsAdded = Array.from(newReasonsGlobal.values());
            }
          }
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
        }

        if (res.warnings.length > 0) {
          setWarnings((prev) => [...prev, ...res.warnings]);
        }

        if (autoRun && nextConcession.rows.length > 0) {
          setProgress({
            percent: 70,
            message: t('Matching orders...', 'بنطابق الطلبات...'),
          });
          const output = await reconWorker.reconcile(
            {
              branch: branchState.branch,
              config: nextConfig,
              concessions: nextConcession.rows,
              outbounds: nextOutbound.rows,
            },
            (percent, message) => setProgress({ percent, message }),
          );
          setBranchState((prev) => ({
            ...prev,
            config: nextConfig,
            rawConcession: nextConcession,
            rawOutbound: nextOutbound,
            statsStore: nextStats,
            output,
          }));
          setMissingOnly(false);
          const { totalUniqueOrders, matchedOutbound, missingOutbound } = output.summary;
          playSound('run');
          showToast(
            'success',
            t(
              `Sample ready: ${totalUniqueOrders} orders · ${matchedOutbound} matched · ${missingOutbound} missing`,
              `الداتا التجريبية جاهزة: ${totalUniqueOrders} طلب · ${matchedOutbound} مطابق · ${missingOutbound} ناقص`,
            ),
          );
        } else {
          setBranchState((prev) => ({
            ...prev,
            config: nextConfig,
            rawConcession: nextConcession,
            rawOutbound: nextOutbound,
            statsStore: nextStats,
          }));
          const parts: string[] = [];
          if (res.concessionStats) {
            const statBits: string[] = [];
            if (statsAdded > 0) statBits.push(`+${statsAdded}`);
            if (statsDup > 0) statBits.push(`${statsDup} dup`);
            if (statsEnriched > 0) statBits.push(`${statsEnriched} enriched`);
            const branchNote = routedBranchCount > 1 ? ` · ${routedBranchCount} branches` : '';
            parts.push(
              statBits.length > 0
                ? `Concession +${res.concessionStats.kept} (Stats: ${statBits.join(', ')}${branchNote})`
                : `Concession +${res.concessionStats.kept}${branchNote}`,
            );
          }
          if (res.outboundStats) parts.push(`Outbound +${res.outboundStats.kept}`);
          if (newBranchesAdded.length > 0) {
            parts.push(t(`New branch: ${newBranchesAdded.join(', ')}`, `فرع جديد: ${newBranchesAdded.join(', ')}`));
          }
          if (newReasonsAdded.length > 0) {
            parts.push(
              t(
                `${newReasonsAdded.length} new reason(s) added disabled`,
                `${newReasonsAdded.length} سبب جديد اتضاف متعطل`,
              ),
            );
          }
          if (parts.length > 0) {
            playSound(res.rejectedFiles.length > 0 ? 'rejected' : 'upload');
            showToast('success', t(`Imported (${parts.join(' · ')})`, `اترفع بنجاح (${parts.join(' · ')})`));
          } else if (res.rejectedFiles.length > 0) {
            playSound('rejected');
            showToast(
              'error',
              t(
                `No valid files imported (${res.rejectedFiles.length} rejected).`,
                `مفيش ملفات سليمة اترفعت (${res.rejectedFiles.length} اترفضوا).`,
              ),
            );
          } else if (rejectedNames.length > 0) {
            playSound('rejected');
          }
        }
      } catch (err) {
        playSound('rejected');
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : t('Failed to read files.', 'مقدرناش نقرا الملفات.'),
        );
      } finally {
        setBusy(false);
        setProgress(null);
      }
    },
    [branchState, branches, firebaseUser, userAccess, runCloudSync, playSound, showToast, t],
  );

  const handleLoadSample = useCallback(() => {
    if (busy) return;
    void runImportPayloads(createSampleFilePayloads(branchState.branch), [], true);
  }, [branchState.branch, busy, runImportPayloads]);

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
      await runImportPayloads(payloads, rejected, false);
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
      setBranchState((prev) => ({ ...prev, output }));
      setMissingOnly(false);
      const { totalUniqueOrders, matchedOutbound, missingOutbound } = output.summary;
      playSound('run');
      showToast(
        'success',
        t(
          `Done: ${totalUniqueOrders} orders · ${matchedOutbound} matched · ${missingOutbound} missing`,
          `تم: ${totalUniqueOrders} طلب · ${matchedOutbound} مطابق · ${missingOutbound} مفقود`,
        ),
      );
    } catch (err) {
      playSound('rejected');
      showToast(
        'error',
        err instanceof Error ? err.message : t('Reconciliation failed.', 'فشلت المطابقة.'),
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [branchState, busy, playSound, showToast, t]);

  // Shortcut: Ctrl/Cmd + Enter runs reconciliation when files are loaded
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (busy || branchState.rawConcession.rows.length === 0) return;
        e.preventDefault();
        void handleRunRecon();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [branchState.rawConcession.rows.length, busy, handleRunRecon]);

  const handleConfirmClear = useCallback(async () => {
    if (!pendingClear) return;
    const action = pendingClear;
    setPendingClear(null);
    const branch = branchState.branch;

    try {
      if (action === 'output') {
        await clearBranchOutput(branch);
        setBranchState((prev) => ({ ...prev, output: null }));
        playSound('clear');
        showToast('success', t(`Cleared results for ${branch}.`, `تم مسح نتائج ${branch}.`));
      } else if (action === 'raw') {
        await clearBranchRaw(branch);
        setBranchState((prev) => ({
          ...prev,
          rawConcession: createEmptyRawConcession(),
          rawOutbound: createEmptyRawOutbound(),
        }));
        setWarnings([]);
        playSound('clear');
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
        playSound('clear');
        showToast('success', t(`Cleared all data for ${branch}.`, `تم مسح كل بيانات ${branch}.`));
      }
    } catch {
      showToast('error', t('Failed to clear data.', 'تعذر المسح.'));
    }
  }, [branchState.branch, pendingClear, playSound, showToast, t]);

  const handleConfirmResetDefaults = useCallback(() => {
    setConfirmResetOpen(false);
    handleUpdateConfig(createDefaultConfig());
    playSound('undo');
    showToast('success', t('Settings reset to defaults.', 'تمت إعادة الإعدادات للافتراضي.'));
  }, [handleUpdateConfig, playSound, showToast, t]);

  const handleConfirmClearStats = useCallback(async () => {
    setConfirmClearStatsOpen(false);
    const branch = branchState.branch;
    try {
      const empty = await clearBranchStats(branch);
      if (firebaseUser && firebaseUser.emailVerified && canUserAccessBranch(userAccess, branch)) {
        await clearCloudBranchStats(firebaseUser.uid, branch);
      }
      setBranchState((prev) => ({ ...prev, statsStore: empty }));
      playSound('clear');
      showToast('success', t(`Cleared stats for ${branch}.`, `تم مسح إحصائيات ${branch}.`));
    } catch {
      showToast('error', t('Failed to clear stats.', 'تعذر مسح الإحصائيات.'));
    }
  }, [branchState.branch, firebaseUser, userAccess, playSound, showToast, t]);

  const handleMigrateLegacyCloud = useCallback(async () => {
    if (!firebaseUser || !userAccess.isAdmin || migratingLegacy) return;
    setMigratingLegacy(true);
    try {
      const results = await migrateAllLegacyBranches(firebaseUser.uid);
      if (results.length === 0) {
        showToast(
          'success',
          t(
            'No legacy branch data found under users/{uid}/branches.',
            'لا توجد بيانات قديمة تحت users/{uid}/branches.',
          ),
        );
      } else {
        const summaryText = results
          .map((r) => `${r.branch} (+${r.migrated})`)
          .join(' · ');
        showToast(
          'success',
          t(
            `Migrated without deleting originals: ${summaryText}`,
            `تم النقل بدون حذف البيانات الأصلية: ${summaryText}`,
          ),
        );
        if (results.some((r) => r.branch === branchState.branch)) {
          void runCloudSync(branchState.branch, branchState.statsStore, { silent: true });
        }
      }
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : t('Legacy migration failed.', 'فشل نقل الإحصائيات القديمة.'),
      );
    } finally {
      setMigratingLegacy(false);
    }
  }, [branchState.branch, branchState.statsStore, firebaseUser, migratingLegacy, runCloudSync, showToast, t, userAccess.isAdmin]);

  const handleSignIn = useCallback(async () => {
    try {
      lastAutoSyncedKeyRef.current = '';
      await signInWithGoogle();
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : t('Sign-in failed.', 'تعذر تسجيل الدخول.'),
      );
    }
  }, [showToast, t]);

  const handleSignOut = useCallback(async () => {
    try {
      lastAutoSyncedKeyRef.current = '';
      await signOutGoogle();
      showToast('success', t('Signed out of cloud sync.', 'تم تسجيل الخروج من المزامنة.'));
    } catch {
      showToast('error', t('Sign-out failed.', 'تعذر تسجيل الخروج.'));
    }
  }, [showToast, t]);

  const handleImportHistoryFile = useCallback(
    async (file: File) => {
      try {
        const buffer = await file.arrayBuffer();
        const parsed = parseStatsHistoryFile(buffer, file.name, branchState.branch);
        if (parsed.rows.length === 0) {
          playSound('rejected');
          showToast(
            'error',
            t('No valid rows found in file.', 'لا توجد صفوف صالحة في الملف.'),
          );
          return;
        }
        const merged = mergeIntoStatsLedger(
          branchState.statsStore,
          parsed.rows,
          branchState.branch,
          { isSample: false, fileName: file.name, recordLog: true },
        );
        await saveBranchStats(branchState.branch, merged.store);
        setBranchState((prev) => ({ ...prev, statsStore: merged.store }));
        if (firebaseUser && firebaseUser.emailVerified && canUserAccessBranch(userAccess, branchState.branch)) {
          void runCloudSync(branchState.branch, merged.store, { silent: true });
        } else {
          void submitLocalUploadForAdmin(branchState.branch, parsed.rows, file.name);
        }
        const invalidNote =
          parsed.skippedInvalidDate > 0 ? ` · ${parsed.skippedInvalidDate} bad date` : '';
        playSound('upload');
        showToast(
          'success',
          t(
            `Stats imported: +${merged.added} new · ${merged.skippedDup} dup${invalidNote}`,
            `تم استيراد الإحصائيات: +${merged.added} جديد · ${merged.skippedDup} مكرر${invalidNote}`,
          ),
        );
      } catch (err) {
        playSound('rejected');
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : t('Failed to import history file.', 'فشل استيراد ملف الإحصائيات.'),
        );
      }
    },
    [branchState.branch, branchState.statsStore, firebaseUser, userAccess, runCloudSync, playSound, showToast, t],
  );

  const handleUndoBatch = useCallback(
    async (batchId: string) => {
      const { store, removedCount } = undoBatchFromStatsLedger(
        branchState.statsStore,
        batchId,
      );
      await saveBranchStats(branchState.branch, store);
      setBranchState((prev) => ({ ...prev, statsStore: store }));
      if (firebaseUser && firebaseUser.emailVerified && canUserAccessBranch(userAccess, branchState.branch)) {
        void runCloudSync(branchState.branch, store, { silent: true });
      }
      playSound('undo');
      showToast(
        'success',
        t(
          `Undid upload (${removedCount} lines removed).`,
          `تم التراجع عن الرفعة (حذف ${removedCount} سطر).`,
        ),
      );
    },
    [branchState.branch, branchState.statsStore, firebaseUser, userAccess, runCloudSync, playSound, showToast, t],
  );

  const handleMergeDeviceUploadsToCloud = useCallback(async () => {
    if (!firebaseUser || !userAccess.isAdmin || !activeAdminDeviceUploads || deviceUploadsBusy) {
      return;
    }
    const targetBranch = activeAdminDeviceUploads.branchCode;
    const docIds = [...activeAdminDeviceUploads.docIds];
    const mergedView = mergeStatsEntriesForView(
      branchState.statsStore,
      activeAdminDeviceUploads.entries,
      targetBranch,
    );
    setDeviceUploadsBusy(true);
    try {
      const syncRes = await syncBranchStatsWithCloud(
        firebaseUser.uid,
        targetBranch,
        mergedView.store,
      );
      await saveBranchStats(targetBranch, syncRes.store);
      await deleteDeviceUploadDocs(docIds);
      setBranchState((prev) =>
        prev.branch === targetBranch ? { ...prev, statsStore: syncRes.store } : prev,
      );
      setAdminDeviceUploads(null);
      showToast(
        'success',
        t(
          `Saved ${activeAdminDeviceUploads.entries.length.toLocaleString()} device row(s) to shared cloud for ${targetBranch}.`,
          `تم حفظ ${activeAdminDeviceUploads.entries.length.toLocaleString()} سطر من الأجهزة في السحابة المشتركة لفرع ${targetBranch}.`,
        ),
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : t('Failed to save device uploads.', 'تعذر حفظ رفعات الأجهزة.'),
      );
    } finally {
      setDeviceUploadsBusy(false);
    }
  }, [activeAdminDeviceUploads, branchState.statsStore, deviceUploadsBusy, firebaseUser, showToast, t, userAccess.isAdmin]);

  const handleConfirmDiscardDeviceUploads = useCallback(async () => {
    setConfirmDiscardDevicesOpen(false);
    if (!userAccess.isAdmin || !activeAdminDeviceUploads || deviceUploadsBusy) return;
    const docIds = [...activeAdminDeviceUploads.docIds];
    setDeviceUploadsBusy(true);
    try {
      await deleteDeviceUploadDocs(docIds);
      setAdminDeviceUploads(null);
      showToast(
        'success',
        t('Discarded pending device uploads.', 'تم حذف رفعات الأجهزة المعلقة.'),
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : t('Failed to discard device uploads.', 'تعذر حذف رفعات الأجهزة.'),
      );
    } finally {
      setDeviceUploadsBusy(false);
    }
  }, [activeAdminDeviceUploads, deviceUploadsBusy, showToast, t, userAccess.isAdmin]);

  const handleOpenBranchStats = useCallback(
    async (branchCode: string) => {
      const target = normalizeBranchCode(branchCode);
      if (!branches.includes(target)) {
        const nextBranches = [...branches, target].sort((a, b) => a.localeCompare(b));
        setBranches(nextBranches);
        await saveAppMeta({ branches: nextBranches, activeBranch: target });
      }
      if (target !== branchState.branch) {
        await handleSelectBranch(target);
      }
      setActiveView('stats');
    },
    [branchState.branch, branches, handleSelectBranch],
  );

  const handleImportSnapshot = useCallback(
    async (snapshot: BranchSnapshot, target: 'active' | 'snapshot-branch') => {
      const targetBranch = target === 'active' ? branchState.branch : snapshot.branch;
      const seededStats =
        snapshot.statsStore ??
        mergeIntoStatsLedger(
          createEmptyBranchStats(),
          snapshot.rawConcession.rows,
          targetBranch,
        ).store;
      const nextState: BranchState = {
        branch: targetBranch,
        config: snapshot.config,
        rawConcession: snapshot.rawConcession,
        rawOutbound: snapshot.rawOutbound,
        output: snapshot.output,
        statsStore: seededStats,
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
      title: t('Clear results', 'مسح النتايج'),
      desc: t(
        `Removes Pick Details and Review Sheet results for ${branchState.branch}.`,
        `هيتمسح شيت تفاصيل السحب وشيت المراجعة لفرع ${branchState.branch} بس.`,
      ),
      label: t('Clear results', 'مسح النتايج'),
    },
    raw: {
      title: t('Clear uploaded files', 'مسح الملفات المرفوعة'),
      desc: t(
        `Removes imported Concession and Outbound rows for ${branchState.branch}.`,
        `هيتمسح داتا الـ Concession والـ Outbound الخام لفرع ${branchState.branch}.`,
      ),
      label: t('Clear files', 'مسح الملفات'),
    },
    all: {
      title: t('Clear all branch data', 'مسح كل داتا الفرع'),
      desc: t(
        `Removes all uploaded files and results for ${branchState.branch}. Settings stay saved.`,
        `هيتمسح كل الملفات والنتايج لفرع ${branchState.branch}. الإعدادات هتفضل محفوظة.`,
      ),
      label: t('Clear all', 'مسح الكل'),
    },
  };

  const concCount = branchState.rawConcession.rows.length;
  const outCount = branchState.rawOutbound.rows.length;
  const hasAnyData = concCount > 0 || outCount > 0 || branchState.output !== null;

  return (
    <div className="relative min-h-screen flex flex-col text-[#151C24] dark:text-[#F1F5F9]">
      {/* Fixed ambient Liquid Glass background with sharp orange & navy shapes */}
      <div className="ambient-canvas" aria-hidden="true">
        <div className="ambient-shape-navy" />
        <div className="ambient-shape-orange" />
        <div className="ambient-accent-ring" />
        <div className="ambient-accent-chip" />
        <div className="ambient-shape-bottom-left" />
        <div className="ambient-shape-bottom" />
      </div>

      <Header
        branches={branches}
        activeBranch={branchState.branch}
        activeView={activeView}
        isAdmin={userAccess.isAdmin}
        onChangeView={setActiveView}
        onSelectBranch={handleSelectBranch}
        onAddBranch={handleAddBranch}
        busy={busy}
      />

      {/* Floating Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`animate-modal-pop fixed bottom-5 end-5 z-50 max-w-sm px-4 py-3 rounded-2xl border shadow-2xl text-xs sm:text-[13px] flex items-center gap-2.5 ${
            toast.kind === 'error'
              ? 'bg-[#FFDAD6] dark:bg-[#5C1414] border-[#BA1A1A]/35 dark:border-[#FECACA]/30 text-[#7F1111] dark:text-[#FECACA]'
              : 'bg-[#131A22] border-white/20 text-white'
          }`}
        >
          {toast.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#FF9900] shrink-0" aria-hidden="true" />
          )}
          <span className="font-medium leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={t('Dismiss', 'إغلاق')}
            className="spring-press ms-1 p-1 rounded-full opacity-75 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Single-Page Workspace */}
      <main className="relative z-10 flex-1 max-w-[1360px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4">
        {!hydrating && authReady && firebaseUser && !canAccessActiveBranch && (
          <div className="animate-surface-enter px-4 py-3 rounded-2xl bg-[#FFDAD6] dark:bg-[#5C1414] border border-[#BA1A1A]/30 dark:border-[#FECACA]/25 text-xs sm:text-[13px] text-[#7F1111] dark:text-[#FECACA] flex flex-wrap items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">
                {userAccess.status === 'no_access'
                  ? t(
                      `No access: ${userAccess.email ?? ''} is not an active member. Ask the admin to grant access. Local file processing still works without sign-in.`,
                      `لا توجد صلاحية: الحساب ${userAccess.email ?? ''} غير مضاف أو معطّل. تواصل مع المسؤول لتفعيل الوصول. معالجة الملفات المحلية لا تزال تعمل بدون تسجيل دخول.`,
                    )
                  : userAccess.status === 'unverified'
                    ? t(
                        'No access: your Google email is not verified. Local file processing still works.',
                        'لا توجد صلاحية: بريد Google غير موثّق. معالجة الملفات المحلية لا تزال تعمل.',
                      )
                    : t(
                        `No cloud access to branch ${branchState.branch}. Local file processing still works.`,
                        `لا توجد صلاحية وصول سحابي للفرع ${branchState.branch}. معالجة الملفات المحلية لا تزال تعمل.`,
                      )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="spring-press h-7 px-3 rounded-full bg-white/85 dark:bg-black/30 border border-[#BA1A1A]/30 dark:border-[#FECACA]/30 text-[#7F1111] dark:text-[#FECACA] text-xs font-semibold hover:bg-white whitespace-nowrap"
            >
              {t('Sign out', 'تسجيل الخروج')}
            </button>
          </div>
        )}

        {hydrating ? (
          <div className="card-surface rounded-[24px] p-6 space-y-4">
            <div className="h-14 bg-[#F8FAFC] dark:bg-[#1A222C] rounded-2xl animate-pulse" />
            <div className="h-72 bg-[#F8FAFC] dark:bg-[#1A222C] rounded-2xl animate-pulse" />
          </div>
        ) : activeView === 'access' && userAccess.isAdmin ? (
          <AccessView
            knownBranches={branches}
            migratingLegacy={migratingLegacy}
            onMigrateLegacy={() => void handleMigrateLegacyCloud()}
            onOpenBranchStats={(code) => void handleOpenBranchStats(code)}
            onBack={() => setActiveView('workspace')}
            onNotify={showToast}
          />
        ) : activeView === 'stats' ? (
          <StatsView
            branch={branchState.branch}
            statsStore={displayedStatsStore}
            latestOutput={branchState.output}
            coreReasons={branchState.config.coreReasons}
            cloudUser={cloudUserInfo}
            accessStatus={userAccess.status}
            canAccessBranch={canAccessActiveBranch}
            isAdmin={userAccess.isAdmin}
            cloudSyncing={cloudSyncing}
            pendingDeviceUploads={
              activeAdminDeviceUploads
                ? {
                    entryCount: activeAdminDeviceUploads.entries.length,
                    deviceCount: activeAdminDeviceUploads.deviceCount,
                    chunkCount: activeAdminDeviceUploads.chunkCount,
                    busy: deviceUploadsBusy,
                    onMergeToCloud: () => void handleMergeDeviceUploadsToCloud(),
                    onDiscard: () => setConfirmDiscardDevicesOpen(true),
                  }
                : null
            }
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onSyncNow={() => {
              void runCloudSync(branchState.branch, branchState.statsStore, { silent: false });
              if (userAccess.isAdmin) {
                void refreshAdminDeviceUploads(branchState.branch);
              }
            }}
            onImportHistoryFile={(file) => void handleImportHistoryFile(file)}
            onUndoBatch={(batchId) => void handleUndoBatch(batchId)}
            onBack={() => setActiveView('workspace')}
            onRequestClearStats={() => setConfirmClearStatsOpen(true)}
          />
        ) : (
          <>
            {/* Hidden shared file input */}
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

            {concCount === 0 && outCount === 0 ? (
              /* Empty State — Solid Card matching Mockup 1 & 12 */
              <section
                className={`animate-surface-enter rounded-[24px] overflow-visible transition-all duration-200 ${
                  dragOver
                    ? 'bg-[#FFEEE0] dark:bg-[#2A1B08] border-2 border-dashed border-[#FF9900] shadow-lg'
                    : 'card-surface'
                }`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!busy) setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                <div className="p-4 sm:p-6 space-y-5">
                  {/* 3-Step Guide Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140]">
                      <div className="w-10 h-10 rounded-full bg-[#131A22] dark:bg-[#FF9900] text-white dark:text-[#131A22] flex items-center justify-center shrink-0">
                        <FileUp className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                          {t('1. Upload files', '١. ارفع الملفات')}
                        </div>
                        <div className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                          {t('Concession & Outbound sheets', 'شيتات الـ Concession والـ Outbound')}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140]">
                      <div className="w-10 h-10 rounded-full bg-[#E6EBF1] dark:bg-[#263140] text-[#44474B] dark:text-[#B8C1CE] flex items-center justify-center shrink-0">
                        <Calendar className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                          {t('2. Pick days', '٢. اختار الأيام')}
                        </div>
                        <div className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                          {t('Filter specific concession dates', 'حدد أيام الـ Concession اللي عايزها')}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#1A222C] border border-[#E2E6EC] dark:border-[#263140]">
                      <div className="w-10 h-10 rounded-full bg-[#E6EBF1] dark:bg-[#263140] text-[#44474B] dark:text-[#B8C1CE] flex items-center justify-center shrink-0">
                        <PlayCircle className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#151C24] dark:text-[#F1F5F9]">
                          {t('3. Run', '٣. شغّل المطابقة')}
                        </div>
                        <div className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                          {t('Match orders to pick records', 'طابق الطلبات بسجلات السحب')}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Dashed Dropzone */}
                  <div
                    className={`rounded-[20px] border-2 border-dashed px-5 py-10 sm:py-14 text-center transition-colors ${
                      dragOver
                        ? 'border-[#FF9900] bg-[#FFF4E5]/70 dark:bg-[#4A2800]/30'
                        : 'border-[#C5C6CB] dark:border-[#364152] bg-[#F8FAFC]/60 dark:bg-[#1A222C]/40'
                    }`}
                  >
                    <div className="mx-auto w-14 h-14 rounded-full bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FF9900] flex items-center justify-center mb-4 shadow-xs">
                      <CloudUpload className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <h1 className="font-heading text-[20px] sm:text-[22px] font-bold tracking-tight text-[#151C24] dark:text-[#F1F5F9] mb-1.5">
                      {t(
                        'Drop your Concession and Outbound files here',
                        'اسحب ملفات Concession و Outbound هنا',
                      )}
                    </h1>
                    <p className="text-[13px] sm:text-sm text-[#44474B] dark:text-[#B8C1CE] max-w-lg mx-auto mb-6">
                      {t(
                        'Supports .xlsx, .xls, or .csv workbooks exported from warehouse tools.',
                        'بيدعم ملفات .xlsx أو .xls أو .csv المصدّرة من أدوات المستودع.',
                      )}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileInputRef.current?.click()}
                        className="spring-press h-10 px-5 rounded-full bg-[#131A22] hover:bg-[#1F2A37] dark:bg-[#F1F5F9] dark:hover:bg-white text-white dark:text-[#131A22] text-[13px] font-semibold inline-flex items-center gap-2 shadow-sm disabled:opacity-50"
                      >
                        <Upload className="w-4 h-4" aria-hidden="true" />
                        <span>{t('Upload files', 'رفع ملفات')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleLoadSample}
                        className="spring-press h-10 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        <FlaskConical
                          className="w-4 h-4 text-[#E47911] dark:text-[#FF9900]"
                          aria-hidden="true"
                        />
                        <span>{t('Load sample', 'تجربة البيانات')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        className="spring-press h-10 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-2"
                      >
                        <Settings className="w-4 h-4 text-[#44474B] dark:text-[#B8C1CE]" aria-hidden="true" />
                        <span>{t('Settings', 'الإعدادات')}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Progress Bar (only while busy) */}
                {progress && (
                  <div className="px-5 pb-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[#44474B] dark:text-[#B8C1CE]">
                      <span>{progress.message}</span>
                      <span className="tabular-nums font-mono">{progress.percent}%</span>
                    </div>
                    <div className="h-2 w-full bg-[#E2E6EC] dark:bg-[#263140] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#FF9900] rounded-full transition-all duration-200"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Detected File Types (Phase 2) */}
                {fileDetections.length > 0 && (
                  <div className="px-5 py-2.5 bg-[#F8FAFC] dark:bg-[#1A222C] border-t border-[#E2E6EC] dark:border-[#263140] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#44474B] dark:text-[#B8C1CE]">
                        {t('Detected:', 'النوع المكتشف:')}
                      </span>
                      {fileDetections.map((fd, idx) => (
                        <span
                          key={`${fd.name}-${idx}`}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
                            fd.kind === 'rejected'
                              ? 'bg-[#FFDAD6] dark:bg-[#5C1414] border-[#BA1A1A]/25 text-[#BA1A1A] dark:text-[#FECACA]'
                              : fd.kind === 'concession'
                                ? 'bg-[#E6F4EA] dark:bg-[#0F3D29] border-[#146C2E]/25 text-[#146C2E] dark:text-[#A7F3D0]'
                                : 'bg-white dark:bg-[#131A22] border-[#C5C6CB] dark:border-[#364152] text-[#151C24] dark:text-[#F1F5F9]'
                          }`}
                        >
                          <span className="truncate max-w-[180px]" title={fd.name} dir="ltr">
                            {fd.name}
                          </span>
                          <span className="font-semibold">
                            {fd.kind === 'concession'
                              ? '· Concession'
                              : fd.kind === 'outbound'
                                ? '· Outbound'
                                : `· ${t('Rejected', 'مرفوض')}`}
                          </span>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFileDetections([])}
                      aria-label={t('Dismiss detected files', 'اخفي القائمة')}
                      className="spring-press p-1 rounded-full text-[#44474B] dark:text-[#B8C1CE] hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Warnings / Unknown Reasons */}
                {(warnings.length > 0 ||
                  unknownReasons.length > 0 ||
                  (branchState.config.newReasons?.length ?? 0) > 0) && (
                  <div className="px-5 py-2.5 bg-[#FFEEE0] dark:bg-[#4A2800] border-t border-[#F5B567] dark:border-[#B45309] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7A3E00] dark:text-[#FDE68A]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                      {warnings.map((w, i) => (
                        <span key={i}>{w}</span>
                      ))}
                      {(branchState.config.newReasons?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className="underline font-semibold hover:opacity-80"
                        >
                          {t(
                            `${branchState.config.newReasons!.length} new reason(s) added disabled — review in Settings`,
                            `${branchState.config.newReasons!.length} سبب جديد اتضافوا متعطلين — راجعهم في الإعدادات`,
                          )}
                        </button>
                      )}
                      {unknownReasons.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className="underline font-semibold hover:opacity-80"
                        >
                          {t(
                            `${unknownReasons.length} new reason(s) found — review in Settings`,
                            `لقينا ${unknownReasons.length} سبب جديد — راجعهم في الإعدادات`,
                          )}
                        </button>
                      )}
                    </div>
                    {warnings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setWarnings([])}
                        aria-label={t('Dismiss warnings', 'اقفل التحذيرات')}
                        className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Bottom Days + Run Strip */}
                <div className="px-4 sm:px-6 py-3.5 bg-[#F8FAFC] dark:bg-[#1A222C] border-t border-[#E2E6EC] dark:border-[#263140] rounded-b-[24px] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-[13px] font-medium text-[#44474B] dark:text-[#B8C1CE]">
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
                      className="spring-press h-8 px-3.5 text-xs font-semibold rounded-full border bg-white dark:bg-[#131A22] text-[#151C24] dark:text-[#F1F5F9] border-[#C5C6CB] dark:border-[#364152]"
                    >
                      {t('ALL', 'الكل')}
                    </button>
                    <span className="text-xs sm:text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
                      {t('Upload a Concession file to pick days', 'ارفع ملف Concession لاختيار الأيام')}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={busy || concCount === 0}
                    onClick={() => void handleRunRecon()}
                    title={t('Run reconciliation (Ctrl+Enter)', 'تشغيل المطابقة (Ctrl+Enter)')}
                    className="spring-press h-9 px-6 rounded-full bg-[#FF9900] text-[#131A22] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:bg-[#FFD699] dark:disabled:bg-[#5E3A00] disabled:text-[#6B4A16] dark:disabled:text-[#FDE68A]/70 disabled:cursor-not-allowed"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>{t('Run', 'تشغيل')}</span>
                  </button>
                </div>
              </section>
            ) : (
              /* Files Loaded — Liquid Glass Floating Toolbar matching Mockup 2, 4, 10, 13 */
              <section
                className={`relative z-30 animate-surface-enter rounded-[24px] overflow-visible transition-all duration-200 ${
                  dragOver
                    ? 'bg-[#FFEEE0] dark:bg-[#2A1B08] border-2 border-dashed border-[#FF9900]'
                    : 'glass-toolbar'
                }`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!busy) setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                {/* Top Row: Upload + Counts + Settings + Clear */}
                <div className="px-4 sm:px-5 pt-3.5 sm:pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => fileInputRef.current?.click()}
                      className="spring-press h-9 px-4 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#151C24] dark:text-[#F1F5F9]" aria-hidden="true" />
                      <span>{t('Upload files', 'رفع ملفات')}</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#44474B] dark:text-[#B8C1CE]">
                      <span>
                        Concession:{' '}
                        <strong className="font-mono font-semibold text-[#151C24] dark:text-[#F1F5F9] tabular-nums">
                          {concCount}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Outbound:{' '}
                        <strong className="font-mono font-semibold text-[#151C24] dark:text-[#F1F5F9] tabular-nums">
                          {outCount}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="spring-press h-9 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D] text-[#151C24] dark:text-[#F1F5F9] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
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
                          className="spring-press h-9 px-3.5 rounded-full bg-white dark:bg-[#1A222C] border border-[#C5C6CB] dark:border-[#364152] hover:bg-[#FFDAD6]/60 dark:hover:bg-[#5C1414]/60 hover:border-[#BA1A1A]/40 text-[#151C24] dark:text-[#F1F5F9] hover:text-[#BA1A1A] dark:hover:text-[#FECACA] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('Clear', 'مسح')}</span>
                          <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                        {clearMenuOpen && (
                          <div
                            role="menu"
                            className="animate-surface-enter glass-menu absolute end-0 mt-2 w-48 rounded-2xl p-1.5 z-50 text-[13px]"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setClearMenuOpen(false);
                                setPendingClear('output');
                              }}
                              className="w-full px-3 py-2 text-start rounded-xl hover:bg-[#131A22]/8 dark:hover:bg-white/12 text-[#151C24] dark:text-[#F1F5F9] transition-colors"
                            >
                              {t('Clear results', 'مسح النتائج')}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setClearMenuOpen(false);
                                setPendingClear('raw');
                              }}
                              className="w-full px-3 py-2 text-start rounded-xl hover:bg-[#131A22]/8 dark:hover:bg-white/12 text-[#151C24] dark:text-[#F1F5F9] transition-colors"
                            >
                              {t('Clear files', 'مسح الملفات')}
                            </button>
                            <div className="my-1 border-t border-black/10 dark:border-white/12" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setClearMenuOpen(false);
                                setPendingClear('all');
                              }}
                              className="w-full px-3 py-2 text-start rounded-xl hover:bg-[#FFDAD6] dark:hover:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA] font-semibold transition-colors"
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
                  <div className="px-4 sm:px-5 pb-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[#44474B] dark:text-[#B8C1CE]">
                      <span>{progress.message}</span>
                      <span className="tabular-nums font-mono">{progress.percent}%</span>
                    </div>
                    <div className="h-2 w-full bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#FF9900] rounded-full transition-all duration-200"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Detected File Types */}
                {fileDetections.length > 0 && (
                  <div className="px-4 sm:px-5 py-2.5 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#44474B] dark:text-[#B8C1CE]">
                        {t('Detected:', 'النوع المكتشف:')}
                      </span>
                      {fileDetections.map((fd, idx) => (
                        <span
                          key={`${fd.name}-${idx}`}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border font-medium ${
                            fd.kind === 'rejected'
                              ? 'bg-[#FFDAD6] dark:bg-[#5C1414] border-[#BA1A1A]/25 text-[#BA1A1A] dark:text-[#FECACA]'
                              : fd.kind === 'concession'
                                ? 'bg-[#E6F4EA] dark:bg-[#0F3D29] border-[#146C2E]/25 text-[#146C2E] dark:text-[#A7F3D0]'
                                : 'bg-white dark:bg-[#1A222C] border-[#C5C6CB] dark:border-[#364152] text-[#151C24] dark:text-[#F1F5F9]'
                          }`}
                        >
                          <span className="truncate max-w-[180px]" title={fd.name} dir="ltr">
                            {fd.name}
                          </span>
                          <span className="font-semibold">
                            {fd.kind === 'concession'
                              ? '· Concession'
                              : fd.kind === 'outbound'
                                ? '· Outbound'
                                : `· ${t('Rejected', 'مرفوض')}`}
                          </span>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFileDetections([])}
                      aria-label={t('Dismiss detected files', 'اخفي القائمة')}
                      className="spring-press p-1 rounded-full text-[#44474B] dark:text-[#B8C1CE] hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Warnings / Unknown Reasons */}
                {(warnings.length > 0 ||
                  unknownReasons.length > 0 ||
                  (branchState.config.newReasons?.length ?? 0) > 0) && (
                  <div className="mx-4 sm:mx-5 mb-2.5 px-4 py-2.5 rounded-2xl bg-[#FFEEE0] dark:bg-[#4A2800] border border-[#F5B567] dark:border-[#B45309] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7A3E00] dark:text-[#FDE68A]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                      {warnings.map((w, i) => (
                        <span key={i}>{w}</span>
                      ))}
                      {(branchState.config.newReasons?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className="underline font-semibold hover:opacity-80"
                        >
                          {t(
                            `${branchState.config.newReasons!.length} new reason(s) added disabled — review in Settings`,
                            `${branchState.config.newReasons!.length} سبب جديد اتضافوا متعطلين — راجعهم في الإعدادات`,
                          )}
                        </button>
                      )}
                      {unknownReasons.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className="underline font-semibold hover:opacity-80"
                        >
                          {t(
                            `${unknownReasons.length} new reason(s) found — review in Settings`,
                            `لقينا ${unknownReasons.length} سبب جديد — راجعهم في الإعدادات`,
                          )}
                        </button>
                      )}
                    </div>
                    {warnings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setWarnings([])}
                        aria-label={t('Dismiss warnings', 'اقفل التحذيرات')}
                        className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Bottom Row: Days Chips + Run Pill */}
                <div className="px-4 sm:px-5 pb-3.5 sm:pb-4 pt-2 border-t border-black/8 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                    <span className="text-[13px] font-medium text-[#44474B] dark:text-[#B8C1CE] me-0.5">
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
                      className={`spring-press h-8 px-3.5 text-xs font-semibold rounded-full border whitespace-nowrap ${
                        branchState.config.selectedDaysMode === 'ALL'
                          ? 'bg-[#131A22] dark:bg-[#F1F5F9] text-white dark:text-[#131A22] border-[#131A22] dark:border-[#F1F5F9]'
                          : 'bg-white dark:bg-[#1A222C] text-[#151C24] dark:text-[#F1F5F9] border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D]'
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
                          className={`spring-press h-8 px-3.5 text-xs rounded-full border whitespace-nowrap tabular-nums font-medium ${
                            active
                              ? 'bg-[#FFEEE0] dark:bg-[#4A2800] text-[#7A3E00] dark:text-[#FFEDD5] border-[#FF9900] font-semibold shadow-xs'
                              : 'bg-white dark:bg-[#1A222C] text-[#151C24] dark:text-[#F1F5F9] border-[#C5C6CB] dark:border-[#364152] hover:bg-[#F8FAFC] dark:hover:bg-[#242F3D]'
                          }`}
                          dir="ltr"
                        >
                          {day.display.slice(0, 6)}
                        </button>
                      );
                    })}

                    {availableDays.length === 0 && (
                      <span className="text-xs text-[#44474B] dark:text-[#B8C1CE]">
                        {t('Upload a Concession file to pick days', 'ارفع ملف Concession لاختيار الأيام')}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy || concCount === 0}
                    onClick={() => void handleRunRecon()}
                    title={t('Run reconciliation (Ctrl+Enter)', 'تشغيل المطابقة (Ctrl+Enter)')}
                    className="spring-press w-full sm:w-auto h-10 sm:h-9 px-6 rounded-full bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>{t('Run', 'تشغيل')}</span>
                  </button>
                </div>
              </section>
            )}

            {/* Results */}
            <ResultsStep
              branch={branchState.branch}
              output={branchState.output}
              copyWithHeaders={branchState.config.copyWithHeaders}
              missingOnly={missingOnly}
              hasRawFiles={concCount > 0}
              copyActor={copyActor}
              canUseCloudCopy={
                Boolean(firebaseUser && firebaseUser.emailVerified && canAccessActiveBranch)
              }
              onChangeMissingOnly={setMissingOnly}
              onNotifyCopy={(text, kind = 'success') => showToast(kind, text)}
            />
          </>
        )}
      </main>

      {/* Subtle Footer (outside tables/exporters — never included in copied or exported data) */}
      <footer className="relative z-10 py-4 text-center text-xs text-[#44474B] dark:text-[#B8C1CE] select-none">
        Powered by Ahmed Al-Basel
      </footer>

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
        onConfirm={() => void handleConfirmClear()}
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

      <ConfirmModal
        open={confirmClearStatsOpen}
        title={t(`Clear ALL stats for ${branchState.branch}?`, `مسح كل إحصائيات فرع ${branchState.branch}؟`)}
        description={t(
          `This permanently deletes accumulated statistics for ${branchState.branch} and cannot be undone. Your raw uploaded files and latest results will remain intact.`,
          `هيتم مسح سجل الإحصائيات المتجمع لفرع ${branchState.branch} نهائياً ومش هتقدر ترجعه. ملفاتك الحالية وآخر النتائج هتفضل محفوظة.`,
        )}
        extraDetails={
          <div className="p-3 rounded-2xl bg-[#FFDAD6]/65 dark:bg-[#5C1414]/70 border border-[#BA1A1A]/30 dark:border-[#FECACA]/25 text-xs font-medium text-[#7F1111] dark:text-[#FECACA] space-y-1">
            <div>
              {t(
                `${branchState.statsStore.entries.length.toLocaleString()} saved line(s) will be deleted from this browser.`,
                `سيتم حذف ${branchState.statsStore.entries.length.toLocaleString()} سطر محفوظ من هذا الجهاز.`,
              )}
            </div>
            {firebaseUser && firebaseUser.emailVerified && canAccessActiveBranch && (
              <div>
                {t(
                  'Warning: Shared cloud stats for this branch will ALSO be wiped for all members!',
                  'تحذير خطير: سيتم مسح إحصائيات السحابة المشتركة لهذا الفرع لكل الأعضاء أيضاً!',
                )}
              </div>
            )}
          </div>
        }
        confirmTextMatch={branchState.branch}
        confirmTextLabel={t(
          `To prevent accidental loss, type ${branchState.branch} to unlock Delete:`,
          `لتفادي المسح بالغلط، اكتب كود الفرع ${branchState.branch} لتفعيل زر المسح:`,
        )}
        confirmLabel={t('Delete stats permanently', 'مسح الإحصائيات نهائياً')}
        destructive
        onConfirm={() => void handleConfirmClearStats()}
        onCancel={() => setConfirmClearStatsOpen(false)}
      />

      <ConfirmModal
        open={confirmDiscardDevicesOpen}
        title={t('Discard pending device uploads', 'حذف رفعات الأجهزة المعلقة')}
        description={t(
          `Delete the ${activeAdminDeviceUploads?.entries.length ?? 0} pending row(s) uploaded from unsigned-in / unassigned devices for ${branchState.branch}? This will not affect already saved cloud stats.`,
          `حذف ${activeAdminDeviceUploads?.entries.length ?? 0} سطر مرفوع من أجهزة غير مسجلة لفرع ${branchState.branch}؟ ده مش هيأثر على الداتا المحفوظة في السحابة.`,
        )}
        confirmLabel={t('Discard', 'حذف')}
        destructive
        onConfirm={() => void handleConfirmDiscardDeviceUploads()}
        onCancel={() => setConfirmDiscardDevicesOpen(false)}
      />
    </div>
  );
}

export default App;
