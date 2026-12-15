import { effect, type Signal, signal } from '@preact/signals';
import { type GenomeJob, type GenomeRunner, startGenomeJob } from '../genome/client';
import { identityOf, sameFile } from '../genome/persist';
import { regionRecord } from '../genome/region';
import type {
  GenomeErrorCode,
  GenomeQuery,
  GenomeRegion,
  GenomeSearchResult,
  Progress,
} from '../genome/types';
import { type GenomeDocument, workspace } from './documents';

/** A job in flight: its progress and how to stop it. */
export interface RunningJob {
  readonly progress: Progress;
  readonly cancel: () => void;
}

export type SearchState =
  | { readonly status: 'idle' }
  | ({ readonly status: 'running'; readonly query: GenomeQuery } & RunningJob)
  | {
      readonly status: 'done';
      readonly query: GenomeQuery;
      readonly result: GenomeSearchResult;
      readonly seconds: number;
    }
  | { readonly status: 'failed'; readonly error: GenomeErrorCode };

/** What a genome document holds only while the app runs: the connected file and the jobs on it. */
export interface GenomeRuntime {
  /** The user's file, once opened or reconnected this session. */
  readonly file: Signal<File | null>;
  readonly indexing: Signal<RunningJob | null>;
  readonly region: Signal<RunningJob | null>;
  readonly regionError: Signal<GenomeErrorCode | null>;
  readonly search: Signal<SearchState>;
}

const runtimes = new Map<string, GenomeRuntime>();

let runner: GenomeRunner = startGenomeJob;

/** Replaces where genome jobs run. For tests. */
export function setGenomeRunner(next: GenomeRunner): void {
  runner = next;
}

export function runtimeOf(docId: string): GenomeRuntime {
  let runtime = runtimes.get(docId);
  if (!runtime) {
    runtime = {
      file: signal(null),
      indexing: signal(null),
      region: signal(null),
      regionError: signal(null),
      search: signal({ status: 'idle' }),
    };
    runtimes.set(docId, runtime);
  }
  return runtime;
}

function stopJobs(runtime: GenomeRuntime): void {
  runtime.indexing.peek()?.cancel();
  runtime.region.peek()?.cancel();
  const search = runtime.search.peek();
  if (search.status === 'running') search.cancel();
}

// A closed genome tab stops its jobs and lets go of its file.
effect(() => {
  const open = new Set(workspace.documents.value.map((doc) => doc.id));
  for (const [id, runtime] of runtimes)
    if (!open.has(id)) {
      stopJobs(runtime);
      runtimes.delete(id);
    }
});

/** Starts a job and mirrors its progress into `slot` until it ends. */
function track<T>(slot: Signal<RunningJob | null>, job: GenomeJob<T>): void {
  slot.value = { progress: { done: 0, total: 1 }, cancel: job.cancel };
  void job.outcome.then(() => {
    slot.value = null;
  });
}

/**
 * Opens a large FASTA file as a genome tab and builds its index in a worker. The tab shows the pass and can stop
 * it; stopping closes the tab. `onFailed` hears why a pass failed; the tab then closes. A file that is already
 * indexed in a tab only activates that tab, and connects the file when the tab came back from a session.
 */
export function openGenomeFile(
  file: File,
  handle: FileSystemFileHandle | null,
  onFailed: (error: GenomeErrorCode) => void,
): string {
  // The same file again (by name and size) goes to its open tab, and connects it if the session restored it.
  const open = workspace.documents
    .peek()
    .find(
      (doc): doc is GenomeDocument => doc.kind === 'genome' && doc.index !== null && sameFile(file, doc.file),
    );
  if (open) {
    const runtime = runtimeOf(open.id);
    if (!runtime.file.peek()) runtime.file.value = file;
    workspace.activate(open.id);
    return open.id;
  }
  const id = workspace.openGenome(identityOf(file), handle);
  const runtime = runtimeOf(id);
  runtime.file.value = file;
  const job = runner({ type: 'index', file }, (progress) => {
    const current = runtime.indexing.peek();
    if (current) runtime.indexing.value = { ...current, progress };
  });
  track(runtime.indexing, job);
  void job.outcome.then((outcome) => {
    if (outcome.ok) workspace.setGenomeIndex(id, outcome.value);
    else {
      workspace.close(id);
      if (outcome.error !== 'cancelled') onFailed(outcome.error);
    }
  });
  return id;
}

/** Stops the first index pass and closes the tab. */
export function cancelIndexing(docId: string): void {
  runtimeOf(docId).indexing.peek()?.cancel();
  workspace.close(docId);
}

export type ConnectResult = 'connected' | 'mismatch' | 'denied' | 'failed';

/** Connects a file the user picked again. It must have the stored name and size. */
export function connectFile(doc: GenomeDocument, file: File): ConnectResult {
  if (!sameFile(file, doc.file)) return 'mismatch';
  runtimeOf(doc.id).file.value = file;
  return 'connected';
}

interface PermissionHandle {
  queryPermission?(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(options: { mode: 'read' }): Promise<PermissionState>;
  getFile(): Promise<File>;
}

/** Reopens the stored file handle, asking the browser for read permission when it needs it. Call from a click. */
export async function reconnectWithHandle(doc: GenomeDocument): Promise<ConnectResult> {
  const handle = doc.handle as unknown as PermissionHandle | null;
  if (!handle) return 'failed';
  try {
    let permission = (await handle.queryPermission?.({ mode: 'read' })) ?? 'granted';
    if (permission !== 'granted')
      permission = (await handle.requestPermission?.({ mode: 'read' })) ?? 'denied';
    if (permission !== 'granted') return 'denied';
    return connectFile(doc, await handle.getFile());
  } catch {
    return 'failed';
  }
}

/** Reads a region of the genome and opens it as a sequence tab. */
export function openRegion(doc: GenomeDocument, region: GenomeRegion): void {
  const runtime = runtimeOf(doc.id);
  const file = runtime.file.peek();
  const entry = doc.index?.sequences[region.sequence];
  if (!file || !entry || !doc.index || runtime.region.peek()) return;
  runtime.regionError.value = null;
  const job = runner(
    {
      type: 'region',
      file,
      compression: doc.index.compression,
      entry,
      start: region.start,
      end: region.end,
    },
    (progress) => {
      const current = runtime.region.peek();
      if (current) runtime.region.value = { ...current, progress };
    },
  );
  track(runtime.region, job);
  void job.outcome.then((outcome) => {
    if (outcome.ok) workspace.open(regionRecord(entry, region, outcome.value));
    else if (outcome.error !== 'cancelled') runtime.regionError.value = outcome.error;
  });
}

/** Searches the whole genome. A new search replaces the one running. */
export function searchGenome(doc: GenomeDocument, query: GenomeQuery): void {
  const runtime = runtimeOf(doc.id);
  const file = runtime.file.peek();
  if (!file || !doc.index) return;
  const previous = runtime.search.peek();
  if (previous.status === 'running') previous.cancel();
  const started = performance.now();
  const job = runner({ type: 'search', file, index: doc.index, query }, (progress) => {
    const current = runtime.search.peek();
    if (current.status === 'running' && current.cancel === job.cancel)
      runtime.search.value = { ...current, progress };
  });
  runtime.search.value = {
    status: 'running',
    query,
    progress: { done: 0, total: file.size },
    cancel: job.cancel,
  };
  void job.outcome.then((outcome) => {
    const current = runtime.search.peek();
    if (current.status !== 'running' || current.cancel !== job.cancel) return;
    if (outcome.ok)
      runtime.search.value = {
        status: 'done',
        query,
        result: outcome.value,
        seconds: (performance.now() - started) / 1000,
      };
    else
      runtime.search.value =
        outcome.error === 'cancelled' ? { status: 'idle' } : { status: 'failed', error: outcome.error };
  });
}
