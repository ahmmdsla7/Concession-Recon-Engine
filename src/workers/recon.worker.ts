/// <reference lib="webworker" />
import { classifyFilePayload, parseConcessionFiles, parseOutboundFiles } from '../lib/parsers';
import { processDailyData } from '../lib/reconcile';
import type { FileDetectionEntry, FilePayload, WorkerRequest, WorkerResponse } from '../types';

declare const self: DedicatedWorkerGlobalScope;

function post(msg: WorkerResponse): void {
  self.postMessage(msg);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;

  try {
    if (req.type === 'import') {
      const concessionFiles: FilePayload[] = [];
      const outboundFiles: FilePayload[] = [];
      const fileDetections: FileDetectionEntry[] = [];
      const rejectedFiles: FileDetectionEntry[] = [];

      for (const f of req.files) {
        const detected = classifyFilePayload(f);
        fileDetections.push(detected);
        if (detected.kind === 'concession') {
          concessionFiles.push(f);
        } else if (detected.kind === 'outbound') {
          outboundFiles.push(f);
        } else {
          rejectedFiles.push(detected);
        }
      }

      let concessions = req.existingConcessions;
      let concessionStatsRows: typeof req.existingConcessions = [];
      let concessionStatsByBranch: Record<string, typeof req.existingConcessions> = {};
      let detectedBranches: string[] = [];
      let outbounds = req.existingOutbounds;
      let outboundHeaders = req.existingOutboundHeaders;
      let concessionStats = null;
      let outboundStats = null;
      const warnings: string[] = [];

      const hasConcession = concessionFiles.length > 0;
      const hasOutbound = outboundFiles.length > 0;

      if (hasConcession) {
        const res = parseConcessionFiles(
          concessionFiles,
          req.branch,
          req.daysPickerLimit,
          concessions,
          (frac, message) => {
            const pct = hasOutbound ? Math.round(frac * 45) : Math.round(frac * 95);
            post({ id: req.id, type: 'progress', percent: pct, message });
          },
        );
        concessions = res.rows;
        concessionStatsRows = res.allBranchRows;
        concessionStatsByBranch = res.statsByBranch;
        detectedBranches = res.detectedBranches;
        concessionStats = res.stats;
        warnings.push(...res.warnings);
      }

      if (hasOutbound) {
        const res = parseOutboundFiles(
          outboundFiles,
          req.branch,
          outbounds,
          outboundHeaders,
          (frac, message) => {
            const base = hasConcession ? 50 : 0;
            const span = hasConcession ? 45 : 95;
            post({ id: req.id, type: 'progress', percent: base + Math.round(frac * span), message });
          },
        );
        outbounds = res.rows;
        outboundHeaders = res.canonicalHeaders;
        outboundStats = res.stats;
        warnings.push(...res.warnings);
      }

      post({ id: req.id, type: 'progress', percent: 100, message: 'File parsing complete' });
      post({
        id: req.id,
        type: 'import-done',
        result: {
          concessions,
          concessionStatsRows,
          concessionStatsByBranch,
          detectedBranches,
          outbounds,
          outboundHeaders,
          concessionStats,
          outboundStats,
          concessionFiles: concessionFiles.map((f) => f.name),
          outboundFiles: outboundFiles.map((f) => f.name),
          rejectedFiles,
          warnings,
          fileDetections,
        },
      });
      return;
    }

    if (req.type === 'reconcile') {
      const output = processDailyData(
        req.branch,
        req.config,
        req.concessions,
        req.outbounds,
        (percent, message) => {
          post({ id: req.id, type: 'progress', percent, message });
        },
      );
      post({ id: req.id, type: 'reconcile-done', result: output });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error while processing.';
    post({ id: req.id, type: 'error', message });
  }
};
