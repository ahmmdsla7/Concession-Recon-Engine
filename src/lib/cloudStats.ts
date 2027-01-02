import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { cleanId, normalizeBranchCode } from '../constants';
import type { BranchStatsStore, StatsLedgerEntry, UploadBatchLog } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { buildStatsDedupKey, cleanProductTitle, createEmptyBranchStats } from './stats';

const CHUNK_SIZE = 400;
const SEP = '\u001f';

function getLegacyMigrationFlagKey(uid: string, branchCode: string): string {
  return `cre_legacy_migrated_v1_${uid}_${branchCode}`;
}

function hasMigratedLegacy(uid: string, branchCode: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(getLegacyMigrationFlagKey(uid, branchCode)) === '1';
  } catch {
    return false;
  }
}

function markMigratedLegacy(uid: string, branchCode: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getLegacyMigrationFlagKey(uid, branchCode), '1');
    }
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeField(val: string, maxLen: number): string {
  return String(val ?? '')
    .replace(/\u001f/g, ' ')
    .replace(/\r?\n/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function encodeEntry(e: StatsLedgerEntry): string {
  return [
    sanitizeField(e.shipIso, 10),
    sanitizeField(e.orderId, 48),
    sanitizeField(e.asin.toUpperCase(), 24),
    sanitizeField(cleanProductTitle(e.product), 260),
    sanitizeField(e.picker, 48),
    sanitizeField(e.concessionReason, 120),
    sanitizeField(e.batchId ?? '', 64),
  ]
    .join(SEP)
    .slice(0, 950);
}

function decodeEntry(raw: string, branchCode: string, fallbackNow: string): StatsLedgerEntry | null {
  if (typeof raw !== 'string' || !raw) return null;
  const parts = raw.split(SEP);
  const shipIso = (parts[0] ?? '').trim();
  const orderId = cleanId(parts[1] ?? '');
  const asin = cleanId(parts[2] ?? '').toUpperCase();
  if (!shipIso && !orderId && !asin) return null;
  const product = cleanProductTitle(parts[3] ?? '');
  const picker = (parts[4] ?? '').trim();
  const concessionReason = (parts[5] ?? '').trim();
  const batchId = (parts[6] ?? '').trim() || undefined;
  const key = buildStatsDedupKey({
    warehouseId: branchCode,
    shipIso,
    orderId,
    asin,
    fingerprint: `${branchCode}|${shipIso}|${orderId}|${asin}`,
  });
  return {
    key,
    warehouseId: branchCode,
    shipIso,
    orderId,
    asin,
    product,
    concessionReason,
    picker,
    batchId,
    firstSeenAt: fallbackNow,
  };
}

function chunkEntriesByMonth(entries: StatsLedgerEntry[]): Map<string, string[]> {
  const realEntries = entries.filter((e) => !e.isSample);
  const byMonth = new Map<string, StatsLedgerEntry[]>();
  for (const e of realEntries) {
    const ym = /^\d{4}-\d{2}/.test(e.shipIso) ? e.shipIso.slice(0, 7) : '0000-00';
    let list = byMonth.get(ym);
    if (!list) {
      list = [];
      byMonth.set(ym, list);
    }
    list.push(e);
  }

  const chunks = new Map<string, string[]>();
  for (const [monthKey, list] of byMonth.entries()) {
    list.sort((a, b) => a.key.localeCompare(b.key));
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const idx = Math.floor(i / CHUNK_SIZE);
      const chunkId = `${monthKey}_${idx}`;
      chunks.set(
        chunkId,
        list.slice(i, i + CHUNK_SIZE).map(encodeEntry),
      );
    }
  }
  return chunks;
}

export interface CloudSyncResult {
  store: BranchStatsStore;
  addedFromCloud: number;
  pushedToCloud: number;
  migratedFromLegacy: number;
  totalCloudLines: number;
}

async function readLegacyUserBranch(
  uid: string,
  branchCode: string,
  nowIso: string,
): Promise<{ entries: StatsLedgerEntry[]; logs: UploadBatchLog[]; duplicatesSkipped: number }> {
  const legacyBranchPath = `users/${uid}/branches/${branchCode}`;
  const legacyChunksPath = `users/${uid}/branches/${branchCode}/statsChunks`;
  const legacyLogsPath = `users/${uid}/branches/${branchCode}/uploadLogs`;

  try {
    const branchSnap = await getDoc(doc(db, legacyBranchPath));
    if (!branchSnap.exists()) {
      return { entries: [], logs: [], duplicatesSkipped: 0 };
    }
    const d = branchSnap.data();
    const duplicatesSkipped = typeof d.duplicatesSkipped === 'number' ? d.duplicatesSkipped : 0;

    const entries: StatsLedgerEntry[] = [];
    const cq = query(
      collection(db, legacyChunksPath),
      where('ownerId', '==', uid),
      limit(200),
    );
    const cSnap = await getDocs(cq);
    cSnap.forEach((docSnap) => {
      const cd = docSnap.data();
      const arr = Array.isArray(cd.entries) ? cd.entries.filter((x): x is string => typeof x === 'string') : [];
      for (const encoded of arr) {
        const decoded = decodeEntry(encoded, branchCode, nowIso);
        if (decoded) entries.push(decoded);
      }
    });

    const logs: UploadBatchLog[] = [];
    const lq = query(
      collection(db, legacyLogsPath),
      where('ownerId', '==', uid),
      limit(50),
    );
    const lSnap = await getDocs(lq);
    lSnap.forEach((docSnap) => {
      const ld = docSnap.data();
      logs.push({
        batchId: String(ld.batchId ?? docSnap.id),
        fileName: String(ld.fileName ?? 'Upload'),
        branchCode,
        addedCount: Number(ld.addedCount ?? 0),
        duplicateCount: Number(ld.duplicateCount ?? 0),
        enrichedCount: Number(ld.enrichedCount ?? 0),
        dateConflictCount: Number(ld.dateConflictCount ?? 0),
        uploadedAt:
          ld.createdAt && typeof ld.createdAt.toDate === 'function'
            ? ld.createdAt.toDate().toISOString()
            : nowIso,
        status: ld.status === 'undone' ? 'undone' : 'active',
      });
    });

    return { entries, logs, duplicatesSkipped };
  } catch {
    // Legacy read is best-effort and non-destructive; ignore if user has no legacy archive.
    return { entries: [], logs: [], duplicatesSkipped: 0 };
  }
}

async function ensureSharedBranchParent(
  uid: string,
  branchCode: string,
  statsMeta: { totalLines: number; duplicatesSkipped: number; chunkCount: number },
): Promise<void> {
  const branchPath = `branches/${branchCode}`;
  const branchRef = doc(db, 'branches', branchCode);
  try {
    const branchSnap = await getDoc(branchRef);
    if (!branchSnap.exists()) {
      await setDoc(branchRef, {
        branchCode,
        totalLines: Math.max(0, Math.round(statsMeta.totalLines)),
        duplicatesSkipped: Math.max(0, Math.round(statsMeta.duplicatesSkipped)),
        chunkCount: Math.max(0, Math.round(statsMeta.chunkCount)),
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(branchRef, {
        totalLines: Math.max(0, Math.round(statsMeta.totalLines)),
        duplicatesSkipped: Math.max(0, Math.round(statsMeta.duplicatesSkipped)),
        chunkCount: Math.max(0, Math.round(statsMeta.chunkCount)),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, branchPath);
  }
}

export async function syncBranchStatsWithCloud(
  uid: string,
  branch: string,
  localStore: BranchStatsStore,
  options?: { forceLegacyMigration?: boolean },
): Promise<CloudSyncResult> {
  const branchCode = normalizeBranchCode(branch);
  const chunksColPath = `branches/${branchCode}/statsChunks`;
  const logsColPath = `branches/${branchCode}/uploadLogs`;
  const branchPath = `branches/${branchCode}`;
  const nowIso = new Date().toISOString();

  // 1. Read remote shared branch metadata + chunks + recent logs (quota-bounded)
  let remoteExists = false;
  let remoteDupSkipped = 0;
  const remoteChunks = new Map<string, string[]>();
  const remoteEntries: StatsLedgerEntry[] = [];
  const remoteLogs: UploadBatchLog[] = [];

  try {
    const branchSnap = await getDoc(doc(db, 'branches', branchCode));
    if (branchSnap.exists()) {
      remoteExists = true;
      const d = branchSnap.data();
      remoteDupSkipped = typeof d.duplicatesSkipped === 'number' ? d.duplicatesSkipped : 0;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, branchPath);
  }

  if (remoteExists) {
    try {
      const cq = query(
        collection(db, chunksColPath),
        where('branchCode', '==', branchCode),
        limit(200),
      );
      const snap = await getDocs(cq);
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const arr = Array.isArray(d.entries) ? d.entries.filter((x): x is string => typeof x === 'string') : [];
        remoteChunks.set(docSnap.id, arr);
        for (const encoded of arr) {
          const decoded = decodeEntry(encoded, branchCode, nowIso);
          if (decoded) remoteEntries.push(decoded);
        }
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksColPath);
    }

    try {
      const lq = query(
        collection(db, logsColPath),
        where('branchCode', '==', branchCode),
        limit(50),
      );
      const snap = await getDocs(lq);
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        remoteLogs.push({
          batchId: String(d.batchId ?? docSnap.id),
          fileName: String(d.fileName ?? 'Upload'),
          branchCode,
          addedCount: Number(d.addedCount ?? 0),
          duplicateCount: Number(d.duplicateCount ?? 0),
          enrichedCount: Number(d.enrichedCount ?? 0),
          dateConflictCount: Number(d.dateConflictCount ?? 0),
          uploadedAt:
            d.createdAt && typeof d.createdAt.toDate === 'function'
              ? d.createdAt.toDate().toISOString()
              : nowIso,
          status: d.status === 'undone' ? 'undone' : 'active',
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, logsColPath);
    }
  }

  // 2. Non-destructive one-time read from legacy users/{uid}/branches/{branchCode}
  let legacyEntries: StatsLedgerEntry[] = [];
  let legacyLogs: UploadBatchLog[] = [];
  let legacyDupSkipped = 0;
  if (options?.forceLegacyMigration || !hasMigratedLegacy(uid, branchCode)) {
    const legacy = await readLegacyUserBranch(uid, branchCode, nowIso);
    legacyEntries = legacy.entries;
    legacyLogs = legacy.logs;
    legacyDupSkipped = legacy.duplicatesSkipped;
    markMigratedLegacy(uid, branchCode);
  }

  // 3. Respect undone batches from remote, legacy, or local
  const undoneBatchIds = new Set<string>();
  const logById = new Map<string, UploadBatchLog>();
  for (const log of [...remoteLogs, ...legacyLogs, ...(localStore.uploadLogs ?? [])]) {
    const prev = logById.get(log.batchId);
    if (!prev) {
      logById.set(log.batchId, log);
    } else if (log.status === 'undone') {
      logById.set(log.batchId, { ...prev, status: 'undone' });
    }
    if (log.status === 'undone') undoneBatchIds.add(log.batchId);
  }

  // 4. Two-way deduplicated merge (remote shared + legacy read-only + local)
  // Key = branch|orderId|asin (no date); always keep the earliest valid shipIso and enrich blanks.
  const mergedMap = new Map<string, StatsLedgerEntry>();
  const remoteKeys = new Set<string>();
  const localKeys = new Set<string>();

  const mergeEntry = (existing: StatsLedgerEntry, incoming: StatsLedgerEntry): boolean => {
    let changed = false;
    if (
      incoming.shipIso &&
      (!existing.shipIso || incoming.shipIso < existing.shipIso)
    ) {
      existing.shipIso = incoming.shipIso;
      changed = true;
    }
    if (!existing.picker && incoming.picker.trim()) {
      existing.picker = incoming.picker.trim();
      changed = true;
    }
    const existingTitle = cleanProductTitle(existing.product);
    const incomingTitle = cleanProductTitle(incoming.product);
    if (!existingTitle && incomingTitle) {
      existing.product = incomingTitle;
      changed = true;
    }
    if (!existing.concessionReason && incoming.concessionReason.trim()) {
      existing.concessionReason = incoming.concessionReason.trim();
      changed = true;
    }
    if (!existing.batchId && incoming.batchId) {
      existing.batchId = incoming.batchId;
    }
    return changed;
  };

  for (const r of remoteEntries) {
    if (r.batchId && undoneBatchIds.has(r.batchId)) continue;
    remoteKeys.add(r.key);
    const existing = mergedMap.get(r.key);
    if (existing) {
      mergeEntry(existing, r);
    } else {
      mergedMap.set(r.key, { ...r });
    }
  }

  let migratedFromLegacy = 0;
  for (const leg of legacyEntries) {
    if (leg.batchId && undoneBatchIds.has(leg.batchId)) continue;
    const existing = mergedMap.get(leg.key);
    if (existing) {
      if (mergeEntry(existing, leg)) {
        migratedFromLegacy++;
      }
    } else {
      mergedMap.set(leg.key, { ...leg });
      migratedFromLegacy++;
    }
  }

  let pushedToCloud = migratedFromLegacy;
  let addedFromCloud = 0;
  const localReal = localStore.entries.filter((e) => !e.isSample);
  for (const l of localReal) {
    if (l.batchId && undoneBatchIds.has(l.batchId)) continue;
    localKeys.add(l.key);
    const existing = mergedMap.get(l.key);
    if (existing) {
      if (mergeEntry(existing, l)) {
        pushedToCloud++;
      }
    } else {
      mergedMap.set(l.key, { ...l });
      pushedToCloud++;
    }
  }

  for (const k of remoteKeys) {
    if (!localKeys.has(k)) addedFromCloud++;
  }

  const mergedEntries = Array.from(mergedMap.values());
  const nextChunks = chunkEntriesByMonth(mergedEntries);
  const resolvedDupSkipped = Math.max(localStore.duplicatesSkipped, remoteDupSkipped, legacyDupSkipped);

  // 5. Write only changed chunks (minimal write units)
  const changedChunkIds: string[] = [];
  for (const [chunkId, entries] of nextChunks.entries()) {
    const prev = remoteChunks.get(chunkId);
    if (!prev || prev.length !== entries.length || prev.some((v, idx) => v !== entries[idx])) {
      changedChunkIds.push(chunkId);
    }
  }
  const deletedChunkIds: string[] = [];
  for (const oldId of remoteChunks.keys()) {
    if (!nextChunks.has(oldId)) deletedChunkIds.push(oldId);
  }

  const needsBranchUpdate =
    !remoteExists ||
    changedChunkIds.length > 0 ||
    deletedChunkIds.length > 0 ||
    mergedEntries.length !== remoteEntries.length;

  if (needsBranchUpdate) {
    await ensureSharedBranchParent(uid, branchCode, {
      totalLines: mergedEntries.length,
      duplicatesSkipped: resolvedDupSkipped,
      chunkCount: nextChunks.size,
    });

    let batch = writeBatch(db);
    let opCount = 0;

    const flush = async () => {
      if (opCount === 0) return;
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, chunksColPath);
      }
      batch = writeBatch(db);
      opCount = 0;
    };

    for (const chunkId of changedChunkIds) {
      const entries = nextChunks.get(chunkId) ?? [];
      const monthKey = chunkId.slice(0, 7);
      const chunkIndex = Number(chunkId.split('_')[1] ?? 0);
      const ref = doc(db, chunksColPath, chunkId);
      if (remoteChunks.has(chunkId)) {
        batch.update(ref, {
          entries,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          branchCode,
          monthKey: /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : '0000-00',
          chunkIndex: Number.isFinite(chunkIndex) ? chunkIndex : 0,
          entries,
          updatedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      opCount++;
      if (opCount >= 350) await flush();
    }

    for (const oldId of deletedChunkIds) {
      batch.delete(doc(db, chunksColPath, oldId));
      opCount++;
      if (opCount >= 350) await flush();
    }

    await flush();
  }

  // 6. Sync new / newly-undone upload logs (only after branch parent exists)
  const shouldSyncLogs = remoteExists || needsBranchUpdate;
  if (shouldSyncLogs) {
    const remoteLogMap = new Map(remoteLogs.map((l) => [l.batchId, l]));
    for (const log of logById.values()) {
      const safeId = log.batchId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
      const existingRemote = remoteLogMap.get(log.batchId);
      const logRef = doc(db, logsColPath, safeId);
      try {
        if (!existingRemote) {
          await setDoc(logRef, {
            branchCode,
            batchId: safeId,
            fileName: sanitizeField(log.fileName || 'Upload', 160),
            addedCount: Math.max(0, Math.round(log.addedCount)),
            duplicateCount: Math.max(0, Math.round(log.duplicateCount)),
            enrichedCount: Math.max(0, Math.round(log.enrichedCount)),
            dateConflictCount: Math.max(0, Math.round(log.dateConflictCount)),
            status: 'active',
            uploadedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (log.status === 'undone') {
            await updateDoc(logRef, {
              status: 'undone',
              updatedAt: serverTimestamp(),
            });
          }
        } else if (existingRemote.status === 'active' && log.status === 'undone') {
          await updateDoc(logRef, {
            status: 'undone',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `${logsColPath}/${safeId}`);
      }
    }
  }

  const sortedLogs = Array.from(logById.values())
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
    .slice(0, 50);

  return {
    store: {
      entries: mergedEntries,
      duplicatesSkipped: resolvedDupSkipped,
      updatedAt: nowIso,
      uploadLogs: sortedLogs,
      ...(localStore.seededVersion !== undefined ? { seededVersion: localStore.seededVersion } : {}),
    },
    addedFromCloud,
    pushedToCloud,
    migratedFromLegacy,
    totalCloudLines: mergedEntries.length,
  };
}

/**
 * Non-destructively migrates all branches found under legacy users/{uid}/branches
 * into shared branches/{branchCode}. Original documents are never modified or deleted.
 */
export async function migrateAllLegacyBranches(
  uid: string,
): Promise<{ branch: string; migrated: number; total: number }[]> {
  const legacyColPath = `users/${uid}/branches`;
  const results: { branch: string; migrated: number; total: number }[] = [];
  let branchCodes: string[] = [];

  try {
    const q = query(
      collection(db, legacyColPath),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    branchCodes = snap.docs.map((d) => normalizeBranchCode(d.id)).filter(Boolean);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, legacyColPath);
  }

  for (const branch of branchCodes) {
    const res = await syncBranchStatsWithCloud(uid, branch, createEmptyBranchStats(), {
      forceLegacyMigration: true,
    });
    results.push({
      branch,
      migrated: res.migratedFromLegacy,
      total: res.totalCloudLines,
    });
  }

  return results;
}

export async function clearCloudBranchStats(uid: string, branch: string): Promise<void> {
  const branchCode = normalizeBranchCode(branch);
  const chunksColPath = `branches/${branchCode}/statsChunks`;
  const logsColPath = `branches/${branchCode}/uploadLogs`;
  const branchRef = doc(db, 'branches', branchCode);

  try {
    const branchSnap = await getDoc(branchRef);
    if (!branchSnap.exists()) return;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `branches/${branchCode}`);
  }

  try {
    const cq = query(collection(db, chunksColPath), where('branchCode', '==', branchCode), limit(200));
    const snap = await getDocs(cq);
    for (const d of snap.docs) {
      await deleteDoc(d.ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, chunksColPath);
  }

  try {
    const lq = query(collection(db, logsColPath), where('branchCode', '==', branchCode), limit(50));
    const snap = await getDocs(lq);
    for (const d of snap.docs) {
      await deleteDoc(d.ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, logsColPath);
  }

  try {
    await updateDoc(branchRef, {
      totalLines: 0,
      duplicatesSkipped: 0,
      chunkCount: 0,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `branches/${branchCode}`);
  }
}
