import { runGenomeJob } from './jobs';
import {
  GenomeError,
  type GenomeErrorCode,
  type GenomeRequest,
  type GenomeResponse,
  type Progress,
  type ResultOfRequest,
} from './types';

export type JobOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: GenomeErrorCode | 'cancelled' };

/** A running genome job. `cancel` stops it at once; the outcome is then `cancelled`. */
export interface GenomeJob<T> {
  readonly outcome: Promise<JobOutcome<T>>;
  cancel(): void;
}

export type GenomeRunner = <R extends GenomeRequest>(
  request: R,
  onProgress: (progress: Progress) => void,
) => GenomeJob<ResultOfRequest<R>>;

const spawn = () => new Worker(new URL('./genome.worker.ts', import.meta.url), { type: 'module' });

/** Each job gets its own worker, so cancelling one is terminating it, wherever the pass is. */
function inWorker<R extends GenomeRequest>(
  request: R,
  onProgress: (progress: Progress) => void,
): GenomeJob<ResultOfRequest<R>> {
  const worker = spawn();
  let settle: (outcome: JobOutcome<ResultOfRequest<R>>) => void = () => {};
  const outcome = new Promise<JobOutcome<ResultOfRequest<R>>>((resolve) => {
    settle = (value) => {
      worker.terminate();
      resolve(value);
    };
  });
  worker.onmessage = (event: MessageEvent<GenomeResponse>) => {
    const message = event.data;
    if (message.type === 'progress') onProgress(message.progress);
    else if (message.type === 'done') settle({ ok: true, value: message.value as ResultOfRequest<R> });
    else settle({ ok: false, error: message.error });
  };
  worker.onerror = () => settle({ ok: false, error: 'readFailed' });
  worker.postMessage(request);
  return { outcome, cancel: () => settle({ ok: false, error: 'cancelled' }) };
}

/** Runs the job on the calling thread. Tests and browsers without workers use it. */
function inline<R extends GenomeRequest>(
  request: R,
  onProgress: (progress: Progress) => void,
): GenomeJob<ResultOfRequest<R>> {
  const controller = new AbortController();
  const outcome = runGenomeJob(request, onProgress, controller.signal).then(
    (value): JobOutcome<ResultOfRequest<R>> => ({ ok: true, value: value as ResultOfRequest<R> }),
    (error: unknown): JobOutcome<ResultOfRequest<R>> => ({
      ok: false,
      error: controller.signal.aborted
        ? 'cancelled'
        : error instanceof GenomeError
          ? error.code
          : 'readFailed',
    }),
  );
  return { outcome, cancel: () => controller.abort(new Error('cancelled')) };
}

/** Starts a genome job in a worker where the environment has workers. */
export const startGenomeJob: GenomeRunner = (request, onProgress) =>
  typeof Worker === 'undefined' ? inline(request, onProgress) : inWorker(request, onProgress);
