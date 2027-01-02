import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  COPY_HEADERS_DEFAULT_VERSION,
  createDefaultConfig,
  createEmptyRawConcession,
  createEmptyRawOutbound,
  DEFAULT_BRANCH,
  normalizeBranchCode,
  PRESET_BRANCHES,
  REASONS_SCHEMA_VERSION,
} from '../constants';
import type {
  BranchConfig,
  BranchSnapshot,
  BranchState,
  BranchStatsStore,
  RawConcessionStore,
  RawOutboundStore,
  ReconOutput,
} from '../types';
import {
  consolidateStatsDuplicates,
  createEmptyBranchStats,
  mergeIntoStatsLedger,
} from './stats';

const DB_NAME = 'concession-recon-engine-db';
const DB_VERSION = 2;

interface AppMeta {
  branches: string[];
  activeBranch: string;
}

interface ReconDB extends DBSchema {
  meta: {
    key: string;
    value: AppMeta;
  };
  branchConfig: {
    key: string;
    value: BranchConfig;
  };
  branchRawConcession: {
    key: string;
    value: RawConcessionStore;
  };
  branchRawOutbound: {
    key: string;
    value: RawOutboundStore;
  };
  branchOutput: {
    key: string;
    value: ReconOutput | null;
  };
  branchStats: {
    key: string;
    value: BranchStatsStore;
  };
}

let dbPromise: Promise<IDBPDatabase<ReconDB>> | null = null;

function getDB(): Promise<IDBPDatabase<ReconDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ReconDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('branchConfig')) db.createObjectStore('branchConfig');
        if (!db.objectStoreNames.contains('branchRawConcession')) {
          db.createObjectStore('branchRawConcession');
        }
        if (!db.objectStoreNames.contains('branchRawOutbound')) {
          db.createObjectStore('branchRawOutbound');
        }
        if (!db.objectStoreNames.contains('branchOutput')) db.createObjectStore('branchOutput');
        if (!db.objectStoreNames.contains('branchStats')) db.createObjectStore('branchStats');
      },
    });
  }
  return dbPromise;
}

export async function loadAppMeta(): Promise<AppMeta> {
  const db = await getDB();
  const saved = await db.get('meta', 'app');
  if (saved && Array.isArray(saved.branches) && saved.branches.length > 0) {
    const obsoletePlaceholders = new Set(['QCA2', 'OCE2', 'QCD7', 'QCD9']);
    const savedCustom = saved.branches
      .map(normalizeBranchCode)
      .filter((code) => code && !obsoletePlaceholders.has(code));
    const merged = Array.from(new Set([...PRESET_BRANCHES, ...savedCustom])).sort((a, b) =>
      a.localeCompare(b),
    );
    const active = merged.includes(normalizeBranchCode(saved.activeBranch))
      ? normalizeBranchCode(saved.activeBranch)
      : DEFAULT_BRANCH;
    return { branches: merged, activeBranch: active };
  }
  const initial: AppMeta = {
    branches: [...PRESET_BRANCHES],
    activeBranch: DEFAULT_BRANCH,
  };
  await db.put('meta', initial, 'app');
  return initial;
}

export async function saveAppMeta(meta: AppMeta): Promise<void> {
  const db = await getDB();
  await db.put('meta', meta, 'app');
}

export async function loadBranchState(branchCode: string): Promise<BranchState> {
  const branch = normalizeBranchCode(branchCode);
  const db = await getDB();
  const [config, rawConcession, rawOutbound, output, savedStats] = await Promise.all([
    db.get('branchConfig', branch),
    db.get('branchRawConcession', branch),
    db.get('branchRawOutbound', branch),
    db.get('branchOutput', branch),
    db.get('branchStats', branch),
  ]);

  const defaults = createDefaultConfig();
  let resolvedConfig: BranchConfig = defaults;
  if (config) {
    const needsReasonMigration = config.reasonsSchemaVersion !== REASONS_SCHEMA_VERSION;
    const needsCopyHeaderMigration =
      config.copyHeadersDefaultVersion !== COPY_HEADERS_DEFAULT_VERSION;
    const needsDedupMigration = config.dedupMode !== 'order-asin';
    resolvedConfig = {
      ...defaults,
      ...config,
      enabledReasons: needsReasonMigration
        ? [...defaults.enabledReasons]
        : Array.isArray(config.enabledReasons)
          ? config.enabledReasons
          : defaults.enabledReasons,
      customReasons: needsReasonMigration
        ? []
        : Array.isArray(config.customReasons)
          ? config.customReasons
          : [],
      coreReasons: Array.isArray(config.coreReasons)
        ? config.coreReasons
        : defaults.coreReasons,
      hiddenReasons: Array.isArray(config.hiddenReasons) ? config.hiddenReasons : [],
      newReasons: Array.isArray(config.newReasons) ? config.newReasons : [],
      selectedDays: Array.isArray(config.selectedDays) ? config.selectedDays : [],
      copyWithHeaders: needsCopyHeaderMigration ? false : Boolean(config.copyWithHeaders),
      dedupMode: 'order-asin',
      reasonsSchemaVersion: REASONS_SCHEMA_VERSION,
      copyHeadersDefaultVersion: COPY_HEADERS_DEFAULT_VERSION,
    };
    if (needsReasonMigration || needsCopyHeaderMigration || needsDedupMigration) {
      await db.put('branchConfig', resolvedConfig, branch);
    }
  }
  const resolvedRawConcession = rawConcession ?? createEmptyRawConcession();
  let resolvedStats = savedStats ?? createEmptyBranchStats();
  let statsDirty = false;

  const realRawRows = resolvedRawConcession.rows.filter(
    (r) => !/_sample\.xlsx$/i.test(r.sourceFile ?? ''),
  );
  if (!savedStats && realRawRows.length > 0) {
    resolvedStats = mergeIntoStatsLedger(
      createEmptyBranchStats(),
      realRawRows,
      branch,
    ).store;
    statsDirty = true;
  } else if (savedStats && savedStats.entries.length > 0) {
    const realEntries = savedStats.entries.filter((entry) => !entry.isSample);
    const hadSamples = realEntries.length !== savedStats.entries.length;
    if (hadSamples && realEntries.length === 0 && !(savedStats.uploadLogs?.length)) {
      resolvedStats = createEmptyBranchStats();
      statsDirty = true;
    } else {
      const baseStore = hadSamples ? { ...savedStats, entries: realEntries } : savedStats;
      const consolidated = consolidateStatsDuplicates(baseStore, branch);
      if (hadSamples || consolidated.store !== baseStore) {
        resolvedStats = consolidated.store;
        statsDirty = true;
      }
    }
  }

  if (statsDirty) {
    await db.put('branchStats', resolvedStats, branch);
  }

  return {
    branch,
    config: resolvedConfig,
    rawConcession: resolvedRawConcession,
    rawOutbound: rawOutbound ?? createEmptyRawOutbound(),
    output: output ?? null,
    statsStore: resolvedStats,
  };
}

export async function loadBranchConfig(branchCode: string): Promise<BranchConfig> {
  const branch = normalizeBranchCode(branchCode);
  const db = await getDB();
  const config = await db.get('branchConfig', branch);
  const defaults = createDefaultConfig();
  if (!config) return defaults;
  const needsReasonMigration = config.reasonsSchemaVersion !== REASONS_SCHEMA_VERSION;
  const needsCopyHeaderMigration =
    config.copyHeadersDefaultVersion !== COPY_HEADERS_DEFAULT_VERSION;
  const needsDedupMigration = config.dedupMode !== 'order-asin';
  const resolved: BranchConfig = {
    ...defaults,
    ...config,
    enabledReasons: needsReasonMigration
      ? [...defaults.enabledReasons]
      : Array.isArray(config.enabledReasons)
        ? config.enabledReasons
        : defaults.enabledReasons,
    customReasons: needsReasonMigration
      ? []
      : Array.isArray(config.customReasons)
        ? config.customReasons
        : [],
    coreReasons: Array.isArray(config.coreReasons)
      ? config.coreReasons
      : defaults.coreReasons,
    hiddenReasons: Array.isArray(config.hiddenReasons) ? config.hiddenReasons : [],
    newReasons: Array.isArray(config.newReasons) ? config.newReasons : [],
    selectedDays: Array.isArray(config.selectedDays) ? config.selectedDays : [],
    copyWithHeaders: needsCopyHeaderMigration ? false : Boolean(config.copyWithHeaders),
    dedupMode: 'order-asin',
    reasonsSchemaVersion: REASONS_SCHEMA_VERSION,
    copyHeadersDefaultVersion: COPY_HEADERS_DEFAULT_VERSION,
  };
  if (needsReasonMigration || needsCopyHeaderMigration || needsDedupMigration) {
    await db.put('branchConfig', resolved, branch);
  }
  return resolved;
}

export async function saveBranchConfig(branchCode: string, config: BranchConfig): Promise<void> {
  const db = await getDB();
  await db.put('branchConfig', config, normalizeBranchCode(branchCode));
}

export async function saveBranchRawConcession(
  branchCode: string,
  store: RawConcessionStore,
): Promise<void> {
  const db = await getDB();
  await db.put('branchRawConcession', store, normalizeBranchCode(branchCode));
}

export async function saveBranchRawOutbound(
  branchCode: string,
  store: RawOutboundStore,
): Promise<void> {
  const db = await getDB();
  await db.put('branchRawOutbound', store, normalizeBranchCode(branchCode));
}

export async function saveBranchOutput(
  branchCode: string,
  output: ReconOutput | null,
): Promise<void> {
  const db = await getDB();
  await db.put('branchOutput', output, normalizeBranchCode(branchCode));
}

export async function clearBranchOutput(branchCode: string): Promise<void> {
  await saveBranchOutput(branchCode, null);
}

export async function clearBranchRaw(branchCode: string): Promise<void> {
  const branch = normalizeBranchCode(branchCode);
  const db = await getDB();
  const tx = db.transaction(['branchRawConcession', 'branchRawOutbound'], 'readwrite');
  await Promise.all([
    tx.objectStore('branchRawConcession').put(createEmptyRawConcession(), branch),
    tx.objectStore('branchRawOutbound').put(createEmptyRawOutbound(), branch),
    tx.done,
  ]);
}

export async function clearBranchAll(branchCode: string): Promise<void> {
  const branch = normalizeBranchCode(branchCode);
  const db = await getDB();
  const tx = db.transaction(
    ['branchRawConcession', 'branchRawOutbound', 'branchOutput'],
    'readwrite',
  );
  await Promise.all([
    tx.objectStore('branchRawConcession').put(createEmptyRawConcession(), branch),
    tx.objectStore('branchRawOutbound').put(createEmptyRawOutbound(), branch),
    tx.objectStore('branchOutput').put(null, branch),
    tx.done,
  ]);
}

export async function loadBranchStats(branchCode: string): Promise<BranchStatsStore> {
  const branch = normalizeBranchCode(branchCode);
  const db = await getDB();
  const saved = await db.get('branchStats', branch);
  if (!saved) return createEmptyBranchStats();
  const realEntries = saved.entries.filter((entry) => !entry.isSample);
  const hadSamples = realEntries.length !== saved.entries.length;
  if (hadSamples && realEntries.length === 0 && !(saved.uploadLogs?.length)) {
    const empty = createEmptyBranchStats();
    await db.put('branchStats', empty, branch);
    return empty;
  }
  const baseStore = hadSamples ? { ...saved, entries: realEntries } : saved;
  const consolidated = consolidateStatsDuplicates(baseStore, branch);
  if (hadSamples || consolidated.store !== baseStore) {
    await db.put('branchStats', consolidated.store, branch);
  }
  return consolidated.store;
}

export async function saveBranchStats(
  branchCode: string,
  store: BranchStatsStore,
): Promise<void> {
  const db = await getDB();
  await db.put('branchStats', store, normalizeBranchCode(branchCode));
}

export async function clearBranchStats(branchCode: string): Promise<BranchStatsStore> {
  const branch = normalizeBranchCode(branchCode);
  const empty = createEmptyBranchStats();
  await saveBranchStats(branch, empty);
  return empty;
}

/** Clears temporary working files & outputs across all branches while keeping meta, config, and lifetime stats. */
export async function clearAllWorkingData(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['branchRawConcession', 'branchRawOutbound', 'branchOutput'],
    'readwrite',
  );
  await Promise.all([
    tx.objectStore('branchRawConcession').clear(),
    tx.objectStore('branchRawOutbound').clear(),
    tx.objectStore('branchOutput').clear(),
    tx.done,
  ]);
}

export async function saveFullBranchState(state: BranchState): Promise<void> {
  const branch = normalizeBranchCode(state.branch);
  const db = await getDB();
  const tx = db.transaction(
    ['branchConfig', 'branchRawConcession', 'branchRawOutbound', 'branchOutput', 'branchStats'],
    'readwrite',
  );
  await Promise.all([
    tx.objectStore('branchConfig').put(state.config, branch),
    tx.objectStore('branchRawConcession').put(state.rawConcession, branch),
    tx.objectStore('branchRawOutbound').put(state.rawOutbound, branch),
    tx.objectStore('branchOutput').put(state.output, branch),
    tx.objectStore('branchStats').put(state.statsStore, branch),
    tx.done,
  ]);
}

export function buildBranchSnapshot(state: BranchState): BranchSnapshot {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    branch: state.branch,
    config: state.config,
    rawConcession: state.rawConcession,
    rawOutbound: state.rawOutbound,
    output: state.output,
    statsStore: state.statsStore,
  };
}

export function parseAndValidateSnapshot(rawJson: string): BranchSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid snapshot structure.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || typeof obj.branch !== 'string') {
    throw new Error('Unsupported snapshot version or missing branch code.');
  }

  const branch = normalizeBranchCode(obj.branch);
  if (!branch) {
    throw new Error('Invalid branch code in snapshot.');
  }

  const defaults = createDefaultConfig();
  const rawCfg = (obj.config && typeof obj.config === 'object' ? obj.config : {}) as Partial<BranchConfig>;

  const rawConc =
    obj.rawConcession && typeof obj.rawConcession === 'object'
      ? (obj.rawConcession as RawConcessionStore)
      : createEmptyRawConcession();

  const rawOut =
    obj.rawOutbound && typeof obj.rawOutbound === 'object'
      ? (obj.rawOutbound as RawOutboundStore)
      : createEmptyRawOutbound();

  if (!Array.isArray(rawConc.rows) || !Array.isArray(rawOut.rows)) {
    throw new Error('Corrupted row arrays in snapshot.');
  }

  return {
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    branch,
    config: {
      ...defaults,
      ...rawCfg,
      enabledReasons: Array.isArray(rawCfg.enabledReasons)
        ? rawCfg.enabledReasons.map(String)
        : defaults.enabledReasons,
      customReasons: Array.isArray(rawCfg.customReasons) ? rawCfg.customReasons.map(String) : [],
      selectedDays: Array.isArray(rawCfg.selectedDays) ? rawCfg.selectedDays.map(String) : [],
    },
    rawConcession: {
      rows: rawConc.rows,
      statsHistory: Array.isArray(rawConc.statsHistory) ? rawConc.statsHistory : [],
      updatedAt: typeof rawConc.updatedAt === 'string' ? rawConc.updatedAt : '',
    },
    rawOutbound: {
      rows: rawOut.rows,
      canonicalHeaders: Array.isArray(rawOut.canonicalHeaders) ? rawOut.canonicalHeaders : [],
      statsHistory: Array.isArray(rawOut.statsHistory) ? rawOut.statsHistory : [],
      updatedAt: typeof rawOut.updatedAt === 'string' ? rawOut.updatedAt : '',
    },
    output: (obj.output as ReconOutput | null) ?? null,
    statsStore:
      obj.statsStore && typeof obj.statsStore === 'object' && Array.isArray((obj.statsStore as BranchStatsStore).entries)
        ? (obj.statsStore as BranchStatsStore)
        : undefined,
  };
}
