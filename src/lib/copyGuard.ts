import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { cleanId, normalizeBranchCode } from '../constants';
import type { CopyGuardRecord, OutputTab } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

export const COPY_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const TX_CHUNK_SIZE = 20;
const PAGE_SIZE = 500;
const CLEANUP_BATCH_SIZE = 400;

export interface CopyActor {
  uid: string;
  name: string;
  email: string;
}

export interface CopyPreviousSnapshot {
  copiedByUid: string;
  copiedByName: string;
  copiedByEmail: string;
  copiedAtMs: number;
}

export interface CopyRowRef {
  orderId: string;
  asin: string;
}

export interface CopyConflict {
  orderId: string;
  asin: string;
  copiedByName: string;
  copiedByEmail: string;
  copiedAtMs: number;
}

export interface CopyUndoEntry {
  docId: string;
  rowKey: string;
  orderId: string;
  asin: string;
  copiedAtMs: number;
  previous: CopyPreviousSnapshot | null;
}

export interface CopyUndoBatch {
  branch: string;
  listType: OutputTab;
  actorUid: string;
  offlineMode: boolean;
  createdAtMs: number;
  entries: CopyUndoEntry[];
}

export interface CopyLogSnapshotState {
  records: Map<string, CopyGuardRecord>;
  offlineMode: boolean;
  loading: boolean;
  error?: string;
}

export function makeCopyRowKey(orderId: string, asin: string): string {
  const normOrder = cleanId(orderId).toLowerCase();
  const normAsin = cleanId(asin).toLowerCase();
  return `${normOrder}|${normAsin}`;
}

function stableHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}_${(h1 >>> 0).toString(36)}`;
}

export function makeCopyDocId(listType: OutputTab, orderId: string, asin: string): string {
  const rawOrder = cleanId(orderId).toUpperCase().replace(/[^A-Z0-9-]/g, '_');
  const rawAsin = cleanId(asin).toUpperCase().replace(/[^A-Z0-9-]/g, '_');
  const direct = `${listType}_${rawOrder}_${rawAsin}`;
  if (direct.length <= 120 && /^[a-zA-Z0-9_-]+$/.test(direct)) {
    return direct;
  }
  return `${listType}_h_${stableHash(`${orderId.trim().toLowerCase()}|${asin.trim().toLowerCase()}`)}`;
}

export function isRecordExpired(copiedAtMs: number, nowMs = Date.now()): boolean {
  return !Number.isFinite(copiedAtMs) || nowMs - copiedAtMs >= COPY_EXPIRY_MS;
}

function localStorageKey(branch: string, listType: OutputTab): string {
  return `cre_copy_log_v1_${normalizeBranchCode(branch)}_${listType}`;
}

interface LocalStoredEntry {
  orderId: string;
  asin: string;
  copiedByUid: string;
  copiedByName: string;
  copiedByEmail: string;
  copiedAtMs: number;
  previous: CopyPreviousSnapshot | null;
}

function mapDocToRecord(
  d: DocumentData,
  listType: OutputTab,
): CopyGuardRecord | null {
  if (d.listType !== listType) return null;
  const copiedAtMs = Number(d.copiedAtMs ?? 0);
  if (!Number.isFinite(copiedAtMs)) return null;
  const orderId = String(d.orderId ?? '');
  const asin = String(d.asin ?? '');
  const key = makeCopyRowKey(orderId, asin);
  return {
    key,
    orderId,
    asin,
    listType,
    copiedByUid: String(d.copiedByUid ?? ''),
    copiedByName: String(d.copiedByName ?? ''),
    copiedByEmail: String(d.copiedByEmail ?? ''),
    copiedAtMs,
    previous:
      d.previous && typeof d.previous === 'object'
        ? {
            copiedByUid: String(d.previous.copiedByUid ?? ''),
            copiedByName: String(d.previous.copiedByName ?? ''),
            copiedByEmail: String(d.previous.copiedByEmail ?? ''),
            copiedAtMs: Number(d.previous.copiedAtMs ?? 0),
          }
        : null,
  };
}

export function readLocalCopyLog(
  branch: string,
  listType: OutputTab,
  nowMs = Date.now(),
): Map<string, CopyGuardRecord> {
  const map = new Map<string, CopyGuardRecord>();
  if (typeof localStorage === 'undefined') return map;
  try {
    const raw = localStorage.getItem(localStorageKey(branch, listType));
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, LocalStoredEntry>;
    if (!parsed || typeof parsed !== 'object') return map;
    let pruned = false;
    const nextRaw: Record<string, LocalStoredEntry> = {};
    for (const [key, item] of Object.entries(parsed)) {
      if (!item || typeof item !== 'object') continue;
      if (isRecordExpired(item.copiedAtMs, nowMs)) {
        pruned = true;
        continue;
      }
      nextRaw[key] = item;
      map.set(key, {
        key,
        orderId: item.orderId,
        asin: item.asin,
        listType,
        copiedByUid: item.copiedByUid,
        copiedByName: item.copiedByName,
        copiedByEmail: item.copiedByEmail,
        copiedAtMs: item.copiedAtMs,
        previous: item.previous ?? null,
      });
    }
    if (pruned) {
      localStorage.setItem(localStorageKey(branch, listType), JSON.stringify(nextRaw));
    }
  } catch {
    // Ignore storage errors
  }
  return map;
}

function readLocalRawMap(branch: string, listType: OutputTab): Record<string, LocalStoredEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(localStorageKey(branch, listType));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalStoredEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalRawMap(
  branch: string,
  listType: OutputTab,
  data: Record<string, LocalStoredEntry>,
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(localStorageKey(branch, listType), JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

async function ensureBranchParentExists(uid: string, branchCode: string): Promise<void> {
  const ref = doc(db, 'branches', branchCode);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        branchCode,
        totalLines: 0,
        duplicatesSkipped: 0,
        chunkCount: 0,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `branches/${branchCode}`);
  }
}

/**
 * Deletes expired copyLog documents (copiedAtMs <= now - 7 days) for this branch + listType.
 * Best-effort background cleanup in bounded writeBatch chunks.
 */
export async function cleanupExpiredCopyLogs(
  branch: string,
  listType: OutputTab,
  cloudAllowed: boolean,
): Promise<number> {
  if (!cloudAllowed || !isOnline()) return 0;
  const branchCode = normalizeBranchCode(branch);
  const cutoffMs = Date.now() - COPY_EXPIRY_MS;
  const colPath = `branches/${branchCode}/copyLog`;
  let deleted = 0;

  try {
    while (true) {
      const q = query(
        collection(db, colPath),
        where('branchCode', '==', branchCode),
        where('listType', '==', listType),
        where('copiedAtMs', '<=', cutoffMs),
        orderBy('copiedAtMs', 'asc'),
        limit(CLEANUP_BATCH_SIZE),
      );
      const snap = await getDocs(q);
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
      deleted += snap.size;
      if (snap.size < CLEANUP_BATCH_SIZE) break;
    }
  } catch {
    // Cleanup is best-effort and never blocks copying
  }
  return deleted;
}

/**
 * Paginated fetch of ALL unexpired copyLog documents for (branch, listType).
 * No silent 1000-doc cap: keeps fetching pages until a page returns < PAGE_SIZE.
 */
export async function preloadCopyLog(
  branch: string,
  listType: OutputTab,
  cloudAllowed: boolean,
): Promise<{ records: Map<string, CopyGuardRecord>; offlineMode: boolean; error?: string }> {
  const branchCode = normalizeBranchCode(branch);
  const nowMs = Date.now();
  const cutoffMs = nowMs - COPY_EXPIRY_MS;
  const localMap = readLocalCopyLog(branchCode, listType, nowMs);

  if (!cloudAllowed || !isOnline()) {
    return { records: localMap, offlineMode: true };
  }

  const colPath = `branches/${branchCode}/copyLog`;
  const merged = new Map<string, CopyGuardRecord>(localMap);
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  try {
    while (true) {
      const q: Query<DocumentData> = lastDoc
        ? query(
            collection(db, colPath),
            where('branchCode', '==', branchCode),
            where('listType', '==', listType),
            where('copiedAtMs', '>', cutoffMs),
            orderBy('copiedAtMs', 'desc'),
            startAfter(lastDoc),
            limit(PAGE_SIZE),
          )
        : query(
            collection(db, colPath),
            where('branchCode', '==', branchCode),
            where('listType', '==', listType),
            where('copiedAtMs', '>', cutoffMs),
            orderBy('copiedAtMs', 'desc'),
            limit(PAGE_SIZE),
          );

      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      snap.forEach((docSnap) => {
        const rec = mapDocToRecord(docSnap.data(), listType);
        if (!rec || isRecordExpired(rec.copiedAtMs, nowMs)) return;
        const existing = merged.get(rec.key);
        if (!existing || rec.copiedAtMs >= existing.copiedAtMs) {
          merged.set(rec.key, rec);
        }
      });

      if (snap.size < PAGE_SIZE) break;
      lastDoc = snap.docs[snap.docs.length - 1];
    }

    // Trigger expired cleanup in background (non-blocking)
    void cleanupExpiredCopyLogs(branchCode, listType, true);
    return { records: merged, offlineMode: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { records: localMap, offlineMode: true, error: msg };
  }
}

/**
 * Realtime subscription to unexpired copyLog records for (branch, listType).
 * - Paginates full initial unexpired set so there is no silent 1000-doc cap.
 * - Subscribes with onSnapshot to receive live updates/deletes from teammates.
 * - Cleans up expired docs in the background.
 */
export function subscribeToCopyLog(
  branch: string,
  listType: OutputTab,
  cloudAllowed: boolean,
  onUpdate: (state: CopyLogSnapshotState) => void,
): Unsubscribe {
  const branchCode = normalizeBranchCode(branch);
  const nowMs = Date.now();
  const localMap = readLocalCopyLog(branchCode, listType, nowMs);

  if (!cloudAllowed || !isOnline()) {
    onUpdate({ records: localMap, offlineMode: true, loading: false });
    return () => {};
  }

  let cancelled = false;
  let initialPagedLoaded = false;
  let liveSnapshotLoaded = false;
  const baseRecords = new Map<string, CopyGuardRecord>(localMap);
  const liveDocRecords = new Map<string, CopyGuardRecord>();
  const deletedKeys = new Set<string>();
  const cutoffMs = nowMs - COPY_EXPIRY_MS;
  const colPath = `branches/${branchCode}/copyLog`;

  const emitMerged = (offlineMode = false, error?: string) => {
    if (cancelled) return;
    const tNow = Date.now();
    const out = new Map<string, CopyGuardRecord>();
    for (const [k, v] of baseRecords.entries()) {
      if (deletedKeys.has(k) || isRecordExpired(v.copiedAtMs, tNow)) continue;
      out.set(k, v);
    }
    for (const [k, v] of liveDocRecords.entries()) {
      if (isRecordExpired(v.copiedAtMs, tNow)) continue;
      const cur = out.get(k);
      if (!cur || v.copiedAtMs >= cur.copiedAtMs) {
        out.set(k, v);
      }
    }
    const stillLoading = !offlineMode && (!initialPagedLoaded || !liveSnapshotLoaded);
    onUpdate({ records: out, offlineMode, loading: stillLoading, error });
  };

  onUpdate({ records: localMap, offlineMode: false, loading: true });

  // 1. Paginated full load of all unexpired records (no silent cap)
  void (async () => {
    let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
    try {
      while (!cancelled) {
        const q: Query<DocumentData> = lastDoc
          ? query(
              collection(db, colPath),
              where('branchCode', '==', branchCode),
              where('listType', '==', listType),
              where('copiedAtMs', '>', cutoffMs),
              orderBy('copiedAtMs', 'desc'),
              startAfter(lastDoc),
              limit(PAGE_SIZE),
            )
          : query(
              collection(db, colPath),
              where('branchCode', '==', branchCode),
              where('listType', '==', listType),
              where('copiedAtMs', '>', cutoffMs),
              orderBy('copiedAtMs', 'desc'),
              limit(PAGE_SIZE),
            );
        const snap: QuerySnapshot<DocumentData> = await getDocs(q);
        if (cancelled) return;
        snap.forEach((docSnap) => {
          const rec = mapDocToRecord(docSnap.data(), listType);
          if (!rec || isRecordExpired(rec.copiedAtMs)) return;
          const prev = baseRecords.get(rec.key);
          if (!prev || rec.copiedAtMs >= prev.copiedAtMs) {
            baseRecords.set(rec.key, rec);
          }
        });
        if (snap.size < PAGE_SIZE) break;
        lastDoc = snap.docs[snap.docs.length - 1];
      }
      initialPagedLoaded = true;
      emitMerged(false);
      // Background expired doc cleanup
      void cleanupExpiredCopyLogs(branchCode, listType, true);
    } catch (err) {
      if (cancelled) return;
      initialPagedLoaded = true;
      const msg = err instanceof Error ? err.message : String(err);
      emitMerged(true, msg);
    }
  })();

  // 2. Realtime onSnapshot listener on unexpired records for immediate teammate updates
  const liveQuery = query(
    collection(db, colPath),
    where('branchCode', '==', branchCode),
    where('listType', '==', listType),
    where('copiedAtMs', '>', cutoffMs),
    orderBy('copiedAtMs', 'desc'),
    limit(PAGE_SIZE),
  );

  const unsub = onSnapshot(
    liveQuery,
    (snapshot) => {
      if (cancelled) return;
      liveSnapshotLoaded = true;
      snapshot.docChanges().forEach((change) => {
        const rec = mapDocToRecord(change.doc.data(), listType);
        if (!rec) return;
        if (change.type === 'removed') {
          liveDocRecords.delete(rec.key);
          baseRecords.delete(rec.key);
          deletedKeys.add(rec.key);
        } else {
          deletedKeys.delete(rec.key);
          liveDocRecords.set(rec.key, rec);
        }
      });
      emitMerged(false);
    },
    (err) => {
      if (cancelled) return;
      liveSnapshotLoaded = true;
      const msg = err instanceof Error ? err.message : String(err);
      emitMerged(true, msg);
    },
  );

  return () => {
    cancelled = true;
    unsub();
  };
}

function recordLocalBatch(
  branchCode: string,
  listType: OutputTab,
  rows: CopyRowRef[],
  actor: CopyActor,
  nowMs: number,
  expectedNewKeys: Set<string>,
): { conflicts: CopyConflict[]; undoBatch: CopyUndoBatch } {
  const raw = readLocalRawMap(branchCode, listType);
  const conflicts: CopyConflict[] = [];
  const entries: CopyUndoEntry[] = [];

  for (const row of rows) {
    const rowKey = makeCopyRowKey(row.orderId, row.asin);
    const prevRaw = raw[rowKey];
    const prevValid = prevRaw && !isRecordExpired(prevRaw.copiedAtMs, nowMs) ? prevRaw : null;

    if (expectedNewKeys.has(rowKey) && prevValid) {
      conflicts.push({
        orderId: row.orderId,
        asin: row.asin,
        copiedByName: prevValid.copiedByName,
        copiedByEmail: prevValid.copiedByEmail,
        copiedAtMs: prevValid.copiedAtMs,
      });
    }

    const previous: CopyPreviousSnapshot | null = prevValid
      ? {
          copiedByUid: prevValid.copiedByUid,
          copiedByName: prevValid.copiedByName,
          copiedByEmail: prevValid.copiedByEmail,
          copiedAtMs: prevValid.copiedAtMs,
        }
      : null;

    raw[rowKey] = {
      orderId: row.orderId.slice(0, 80),
      asin: row.asin.slice(0, 32),
      copiedByUid: actor.uid,
      copiedByName: actor.name.slice(0, 120),
      copiedByEmail: actor.email.slice(0, 128),
      copiedAtMs: nowMs,
      previous,
    };

    entries.push({
      docId: makeCopyDocId(listType, row.orderId, row.asin),
      rowKey,
      orderId: row.orderId,
      asin: row.asin,
      copiedAtMs: nowMs,
      previous,
    });
  }

  writeLocalRawMap(branchCode, listType, raw);
  return {
    conflicts,
    undoBatch: {
      branch: branchCode,
      listType,
      actorUid: actor.uid,
      offlineMode: true,
      createdAtMs: nowMs,
      entries,
    },
  };
}

export async function claimCopyWithTransaction(params: {
  branch: string;
  listType: OutputTab;
  rows: CopyRowRef[];
  expectedNewKeys: Set<string>;
  actor: CopyActor;
  cloudAllowed: boolean;
}): Promise<{
  conflicts: CopyConflict[];
  undoBatch: CopyUndoBatch;
  offlineMode: boolean;
  cloudWriteFailed: boolean;
  errorMessage?: string;
  records: Map<string, CopyGuardRecord>;
}> {
  const branchCode = normalizeBranchCode(params.branch);
  const nowMs = Date.now();

  // Deduplicate rows by Order ID + ASIN so a single batch never collides with itself
  const uniqueMap = new Map<string, CopyRowRef>();
  for (const r of params.rows) {
    const key = makeCopyRowKey(r.orderId, r.asin);
    if (!uniqueMap.has(key)) uniqueMap.set(key, r);
  }
  const uniqueRows = Array.from(uniqueMap.values());

  if (!params.cloudAllowed || !isOnline()) {
    const localRes = recordLocalBatch(
      branchCode,
      params.listType,
      uniqueRows,
      params.actor,
      nowMs,
      params.expectedNewKeys,
    );
    return {
      conflicts: localRes.conflicts,
      undoBatch: localRes.undoBatch,
      offlineMode: true,
      cloudWriteFailed: false,
      records: readLocalCopyLog(branchCode, params.listType, nowMs),
    };
  }

  const colPath = `branches/${branchCode}/copyLog`;
  const conflicts: CopyConflict[] = [];
  const undoEntries: CopyUndoEntry[] = [];

  try {
    await ensureBranchParentExists(params.actor.uid, branchCode);

    for (let i = 0; i < uniqueRows.length; i += TX_CHUNK_SIZE) {
      const slice = uniqueRows.slice(i, i + TX_CHUNK_SIZE);

      // Collect per transaction attempt so retries NEVER duplicate conflicts/undoEntries
      const committed = await runTransaction(db, async (tx) => {
        const attemptConflicts: CopyConflict[] = [];
        const attemptUndoEntries: CopyUndoEntry[] = [];

        // Read phase first (required by Firestore transactions)
        const snaps = await Promise.all(
          slice.map((row) => {
            const docId = makeCopyDocId(params.listType, row.orderId, row.asin);
            return tx.get(doc(db, colPath, docId));
          }),
        );

        // Write phase
        for (let idx = 0; idx < slice.length; idx++) {
          const row = slice[idx];
          const snap = snaps[idx];
          const docId = makeCopyDocId(params.listType, row.orderId, row.asin);
          const rowKey = makeCopyRowKey(row.orderId, row.asin);
          let previous: CopyPreviousSnapshot | null = null;

          if (snap.exists()) {
            const d = snap.data();
            const prevMs = Number(d.copiedAtMs ?? 0);
            if (!isRecordExpired(prevMs, nowMs)) {
              previous = {
                copiedByUid: String(d.copiedByUid ?? ''),
                copiedByName: String(d.copiedByName ?? ''),
                copiedByEmail: String(d.copiedByEmail ?? ''),
                copiedAtMs: prevMs,
              };
              if (params.expectedNewKeys.has(rowKey)) {
                attemptConflicts.push({
                  orderId: row.orderId,
                  asin: row.asin,
                  copiedByName: previous.copiedByName,
                  copiedByEmail: previous.copiedByEmail,
                  copiedAtMs: previous.copiedAtMs,
                });
              }
            }
          }

          tx.set(doc(db, colPath, docId), {
            branchCode,
            listType: params.listType,
            orderId: row.orderId.slice(0, 80),
            asin: row.asin.slice(0, 32),
            copiedByUid: params.actor.uid,
            copiedByName: params.actor.name.slice(0, 120),
            copiedByEmail: params.actor.email.slice(0, 128),
            copiedAtMs: nowMs,
            previous,
            updatedAt: serverTimestamp(),
          });

          attemptUndoEntries.push({
            docId,
            rowKey,
            orderId: row.orderId,
            asin: row.asin,
            copiedAtMs: nowMs,
            previous,
          });
        }

        return { attemptConflicts, attemptUndoEntries };
      });

      // Append ONLY after transaction succeeds
      conflicts.push(...committed.attemptConflicts);
      undoEntries.push(...committed.attemptUndoEntries);
    }

    // Mirror locally so offline reads see recent self-copies
    recordLocalBatch(
      branchCode,
      params.listType,
      uniqueRows,
      params.actor,
      nowMs,
      new Set(),
    );

    const updated = await preloadCopyLog(branchCode, params.listType, true);
    return {
      conflicts,
      undoBatch: {
        branch: branchCode,
        listType: params.listType,
        actorUid: params.actor.uid,
        offlineMode: false,
        createdAtMs: nowMs,
        entries: undoEntries,
      },
      offlineMode: false,
      cloudWriteFailed: false,
      records: updated.records,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    // Fallback to localStorage if cloud write fails, and explicitly surface cloudWriteFailed
    const localRes = recordLocalBatch(
      branchCode,
      params.listType,
      uniqueRows,
      params.actor,
      nowMs,
      params.expectedNewKeys,
    );
    return {
      conflicts: localRes.conflicts,
      undoBatch: localRes.undoBatch,
      offlineMode: true,
      cloudWriteFailed: true,
      errorMessage,
      records: readLocalCopyLog(branchCode, params.listType, nowMs),
    };
  }
}

export async function undoLastCopy(
  batch: CopyUndoBatch,
  cloudAllowed: boolean,
): Promise<{
  restored: number;
  skipped: number;
  offlineMode: boolean;
  cloudWriteFailed: boolean;
  errorMessage?: string;
  records: Map<string, CopyGuardRecord>;
}> {
  const nowMs = Date.now();
  let restored = 0;
  let skipped = 0;

  // Always revert local mirror safely (never erase newer/different record)
  const raw = readLocalRawMap(batch.branch, batch.listType);
  for (const entry of batch.entries) {
    const cur = raw[entry.rowKey];
    if (cur && cur.copiedByUid === batch.actorUid && cur.copiedAtMs === entry.copiedAtMs) {
      if (entry.previous && !isRecordExpired(entry.previous.copiedAtMs, nowMs)) {
        raw[entry.rowKey] = {
          orderId: entry.orderId,
          asin: entry.asin,
          copiedByUid: entry.previous.copiedByUid,
          copiedByName: entry.previous.copiedByName,
          copiedByEmail: entry.previous.copiedByEmail,
          copiedAtMs: entry.previous.copiedAtMs,
          previous: null,
        };
      } else {
        delete raw[entry.rowKey];
      }
      if (batch.offlineMode) restored++;
    } else if (batch.offlineMode) {
      skipped++;
    }
  }
  writeLocalRawMap(batch.branch, batch.listType, raw);

  if (batch.offlineMode || !cloudAllowed || !isOnline()) {
    return {
      restored,
      skipped,
      offlineMode: true,
      cloudWriteFailed: false,
      records: readLocalCopyLog(batch.branch, batch.listType, nowMs),
    };
  }

  const colPath = `branches/${batch.branch}/copyLog`;
  try {
    for (let i = 0; i < batch.entries.length; i += TX_CHUNK_SIZE) {
      const slice = batch.entries.slice(i, i + TX_CHUNK_SIZE);

      // Collect per transaction attempt so retries NEVER double-count restored/skipped
      const committed = await runTransaction(db, async (tx) => {
        let attemptRestored = 0;
        let attemptSkipped = 0;

        const snaps = await Promise.all(
          slice.map((entry) => tx.get(doc(db, colPath, entry.docId))),
        );

        for (let idx = 0; idx < slice.length; idx++) {
          const entry = slice[idx];
          const snap = snaps[idx];
          if (!snap.exists()) {
            attemptSkipped++;
            continue;
          }
          const d = snap.data();
          const isOwnExactCopy =
            d.copiedByUid === batch.actorUid && Number(d.copiedAtMs) === entry.copiedAtMs;
          if (!isOwnExactCopy) {
            // Someone else copied it afterwards — never erase their record!
            attemptSkipped++;
            continue;
          }
          if (entry.previous && !isRecordExpired(entry.previous.copiedAtMs, nowMs)) {
            tx.update(doc(db, colPath, entry.docId), {
              copiedByUid: entry.previous.copiedByUid,
              copiedByName: entry.previous.copiedByName,
              copiedByEmail: entry.previous.copiedByEmail,
              copiedAtMs: entry.previous.copiedAtMs,
              previous: null,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.delete(doc(db, colPath, entry.docId));
          }
          attemptRestored++;
        }

        return { attemptRestored, attemptSkipped };
      });

      restored += committed.attemptRestored;
      skipped += committed.attemptSkipped;
    }

    const updated = await preloadCopyLog(batch.branch, batch.listType, true);
    return {
      restored,
      skipped,
      offlineMode: false,
      cloudWriteFailed: false,
      records: updated.records,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    return {
      restored,
      skipped,
      offlineMode: true,
      cloudWriteFailed: true,
      errorMessage,
      records: readLocalCopyLog(batch.branch, batch.listType, nowMs),
    };
  }
}
