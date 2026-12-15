import { runGenomeJob } from './jobs';
import { GenomeError, type GenomeRequest, type GenomeResponse } from './types';

const scope = self as unknown as DedicatedWorkerGlobalScope;

/** Progress messages at most this often, so a fast pass does not flood the main thread. */
const PROGRESS_INTERVAL_MS = 100;

scope.onmessage = async (event: MessageEvent<GenomeRequest>) => {
  let last = 0;
  const post = (message: GenomeResponse, transfer: Transferable[] = []) =>
    scope.postMessage(message, transfer);
  try {
    const value = await runGenomeJob(event.data, (progress) => {
      const now = performance.now();
      if (now - last < PROGRESS_INTERVAL_MS) return;
      last = now;
      post({ type: 'progress', progress });
    });
    post({ type: 'done', value }, value instanceof Uint8Array ? [value.buffer] : []);
  } catch (error) {
    post({ type: 'failed', error: error instanceof GenomeError ? error.code : 'readFailed' });
  }
};
