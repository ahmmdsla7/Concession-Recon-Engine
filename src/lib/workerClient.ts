import type {
  BranchConfig,
  ConcessionRow,
  FilePayload,
  ImportWorkerResult,
  OutboundRow,
  ReconOutput,
  WorkerRequest,
  WorkerResponse,
} from '../types';

type ProgressHandler = (percent: number, message: string) => void;

class ReconWorkerClient {
  private worker: Worker | null = null;
  private pending = new Map<
    string,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      onProgress?: ProgressHandler;
    }
  >();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/recon.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        if (msg.type === 'progress') {
          entry.onProgress?.(msg.percent, msg.message);
        } else if (msg.type === 'import-done') {
          this.pending.delete(msg.id);
          entry.resolve(msg.result);
        } else if (msg.type === 'reconcile-done') {
          this.pending.delete(msg.id);
          entry.resolve(msg.result);
        } else if (msg.type === 'error') {
          this.pending.delete(msg.id);
          entry.reject(new Error(msg.message));
        }
      };
      this.worker.onerror = (ev) => {
        const err = new Error(ev.message || 'تعذر تشغيل المعالج الخلفي (Web Worker).');
        for (const entry of this.pending.values()) {
          entry.reject(err);
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  private dispatch<T>(
    req: WorkerRequest,
    transfer: Transferable[] = [],
    onProgress?: ProgressHandler,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const worker = this.ensureWorker();
      this.pending.set(req.id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        onProgress,
      });
      worker.postMessage(req, transfer);
    });
  }

  async importFiles(
    params: {
      branch: string;
      daysPickerLimit: number;
      files: FilePayload[];
      existingConcessions: ConcessionRow[];
      existingOutbounds: OutboundRow[];
      existingOutboundHeaders: string[];
    },
    onProgress?: ProgressHandler,
  ): Promise<ImportWorkerResult> {
    const id = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const transfers = params.files.map((f) => f.buffer);
    return this.dispatch<ImportWorkerResult>(
      {
        id,
        type: 'import',
        ...params,
      },
      transfers,
      onProgress,
    );
  }

  async reconcile(
    params: {
      branch: string;
      config: BranchConfig;
      concessions: ConcessionRow[];
      outbounds: OutboundRow[];
    },
    onProgress?: ProgressHandler,
  ): Promise<ReconOutput> {
    const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return this.dispatch<ReconOutput>(
      {
        id,
        type: 'reconcile',
        ...params,
      },
      [],
      onProgress,
    );
  }
}

export const reconWorker = new ReconWorkerClient();
