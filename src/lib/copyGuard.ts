import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { cleanId, normalizeBranchCode } from '../constants';
import type { CopyGuardRecord, OutputTab } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

export const COPY_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const TX_CHUNK_SIZE = 20;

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

export async function preloadCopyLog(
  branch: string,
  listType: OutputTab,
  cloudAllowed: boolean,
): Promise<{ records: Map<string, CopyGuardRecord>; offlineMode: boolean }> {
  const branchCode = normalizeBranchCode(branch);
  const nowMs = Date.now();
  const localMap = readLocalCopyLog(branchCode, listType, nowMs);

  if (!cloudAllowed || !isOnline()) {
    return { records: localMap, offlineMode: true };
  }

  const colPath = `branches/${branchCode}/copyLog`;
  try {
    const q = query(
      collection(db, colPath),
      where('branchCode', '==', branchCode),
      limit(1000),
    );
    const snap = await getDocs(q);
    const merged = new Map<string, CopyGuardRecord>(localMap);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (d.listType !== listType) return;
      const copiedAtMs = Number(d.copiedAtMs ?? 0);
      if (isRecordExpired(copiedAtMs, nowMs)) return;
      const orderId = String(d.orderId ?? '');
      const asin = String(d.asin ?? '');
      const key = makeCopyRowKey(orderId, asin);
      const existing = merged.get(key);
      if (!existing || copiedAtMs >= existing.copiedAtMs) {
        merged.set(key, {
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
        });
      }
    });
    return { records: merged, offlineMode: false };
  } catch {
    // Gracefully degrade to local 7-day cache when offline or unreachable
    return { records: localMap, offlineMode: true };
  }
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
      await runTransaction(db, async (tx) => {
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
                conflicts.push({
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

          undoEntries.push({
            docId,
            rowKey,
            orderId: row.orderId,
            asin: row.asin,
            copiedAtMs: nowMs,
            previous,
          });
        }
      });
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
      records: updated.records,
    };
  } catch {
    // Fallback to localStorage if network drops mid-copy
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
      records: readLocalCopyLog(batch.branch, batch.listType, nowMs),
    };
  }

  const colPath = `branches/${batch.branch}/copyLog`;
  for (let i = 0; i < batch.entries.length; i += TX_CHUNK_SIZE) {
    const slice = batch.entries.slice(i, i + TX_CHUNK_SIZE);
    await runTransaction(db, async (tx) => {
      const snaps = await Promise.all(
        slice.map((entry) => tx.get(doc(db, colPath, entry.docId))),
      );

      for (let idx = 0; idx < slice.length; idx++) {
        const entry = slice[idx];
        const snap = snaps[idx];
        if (!snap.exists()) {
          skipped++;
          continue;
        }
        const d = snap.data();
        const isOwnExactCopy =
          d.copiedByUid === batch.actorUid && Number(d.copiedAtMs) === entry.copiedAtMs;
        if (!isOwnExactCopy) {
          // Someone else copied it afterwards — never erase their record!
          skipped++;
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
        restored++;
      }
    });
  }

  const updated = await preloadCopyLog(batch.branch, batch.listType, true);
  return {
    restored,
    skipped,
    offlineMode: false,
    records: updated.records,
  };
}
