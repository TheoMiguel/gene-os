import { FastaIndexer } from './indexer';
import { RegionReader } from './region';
import { GenomeSearch } from './search';
import { compressionOf, fileChunks, textChunks } from './source';
import {
  GenomeError,
  type GenomeIndex,
  type GenomeRequest,
  type GenomeSearchResult,
  type Progress,
} from './types';

export type ReportProgress = (progress: Progress) => void;

function checkCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw signal.reason;
}

/** One pass over the file builds its index. */
async function indexFile(file: File, report: ReportProgress, signal?: AbortSignal): Promise<GenomeIndex> {
  const compression = await compressionOf(file);
  const indexer = new FastaIndexer();
  for await (const chunk of textChunks(file, compression, (done) => report({ done, total: file.size }))) {
    checkCancelled(signal);
    indexer.push(chunk);
  }
  const index = indexer.finish(compression);
  if (!index) throw new GenomeError('notFasta');
  return index;
}

/**
 * Reads one region. An uncompressed file is read only where the region lies; a gzip file is inflated from its
 * start up to the region, because gzip has no random access.
 */
async function readRegion(
  request: Extract<GenomeRequest, { type: 'region' }>,
  report: ReportProgress,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const { file, entry, start, end } = request;
  const reader = new RegionReader(entry, start, end);
  const stop = Math.min(reader.to, request.compression === 'gzip' ? Number.POSITIVE_INFINITY : file.size);
  // The bytes up to the region's end, when the arithmetic knows it; else an estimate for the progress bar.
  const goal = Number.isFinite(reader.to) ? reader.to : reader.from + (end - start) * 1.02;
  let at = request.compression === 'gzip' ? 0 : reader.from;
  const chunks =
    request.compression === 'gzip' ? textChunks(file, 'gzip') : fileChunks(file, reader.from, stop);
  for await (const chunk of chunks) {
    checkCancelled(signal);
    reader.push(chunk, at);
    at += chunk.length;
    report({ done: Math.min(at, goal), total: goal });
    if (reader.done) break;
  }
  if (!reader.done) throw new GenomeError('readFailed');
  return reader.result();
}

async function searchFile(
  request: Extract<GenomeRequest, { type: 'search' }>,
  report: ReportProgress,
  signal?: AbortSignal,
): Promise<GenomeSearchResult> {
  const { file, index, query } = request;
  const search = new GenomeSearch(query);
  for await (const chunk of textChunks(file, index.compression, (done) =>
    report({ done, total: file.size }),
  )) {
    checkCancelled(signal);
    search.push(chunk);
  }
  return search.finish();
}

/** Runs one genome job. Rejects with a `GenomeError`; a failed file read becomes `readFailed`. */
export async function runGenomeJob(
  request: GenomeRequest,
  report: ReportProgress,
  signal?: AbortSignal,
): Promise<unknown> {
  try {
    switch (request.type) {
      case 'index':
        return await indexFile(request.file, report, signal);
      case 'region':
        return await readRegion(request, report, signal);
      case 'search':
        return await searchFile(request, report, signal);
    }
  } catch (error) {
    if (error instanceof GenomeError || signal?.aborted) throw error;
    throw new GenomeError('readFailed');
  }
}
