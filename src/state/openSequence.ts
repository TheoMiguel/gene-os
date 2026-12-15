import type { SeqRecord } from '../engine/types';
import { readSequenceFile, readSequenceText } from '../formats';
import type { ReadResult } from '../formats/types';
import { compressionOf, contentKind, headOf, readTextUpTo } from '../genome/source';
import { GenomeError, type GenomeErrorCode, LARGE_FILE_BYTES } from '../genome/types';
import { workspace } from './documents';
import { openGenomeFile } from './genomes';

/** What the user handed the new-sequence view: pasted text or a file. */
export type SequenceInput =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'file';
      readonly file: File;
      /** Where the browser gave one: lets a genome tab reopen the file in a later session. */
      readonly handle?: FileSystemFileHandle | null;
    };

/** Why an input could not become a sequence. The UI translates each code. */
export type LoadErrorCode =
  | 'empty'
  | 'invalidCharacters'
  | 'accessionNeedsNetwork'
  | 'unknownFormat'
  | 'malformed'
  | 'readFailed'
  /** FASTQ: raw sequencer reads, which GENE_OS does not handle. */
  | 'rawReads'
  /** Above the large-file size and not FASTA: only FASTA opens in large-file mode. */
  | 'tooLargeNotFasta'
  | 'badGzip';

export type LoadResult =
  | {
      readonly ok: true;
      readonly records: readonly SeqRecord[];
      /** Records the file holds beyond the ones opened, or 0. */
      readonly notOpened: number;
    }
  /** A large FASTA file opened as a genome tab; its index builds in the background. */
  | { readonly ok: true; readonly genome: string }
  | { readonly ok: false; readonly error: LoadErrorCode };

/** A file with more records than this opens its first ones only, so one drop cannot flood the tab bar. */
export const MAX_RECORDS_PER_INPUT = 50;

const ACCESSION = /^[A-Z]{1,6}_?\d{5,}(\.\d+)?$/i;

const ERROR_OF_READ: Readonly<Record<string, LoadErrorCode>> = {
  empty: 'empty',
  unknown_format: 'unknownFormat',
  malformed: 'malformed',
  no_sequence: 'invalidCharacters',
};

function toLoadResult(read: ReadResult): LoadResult {
  if (!read.ok) return { ok: false, error: ERROR_OF_READ[read.error.code] ?? 'malformed' };
  if (read.records.length === 0) return { ok: false, error: 'invalidCharacters' };
  return {
    ok: true,
    records: read.records.slice(0, MAX_RECORDS_PER_INPUT),
    notOpened: Math.max(0, read.records.length - MAX_RECORDS_PER_INPUT),
  };
}

/** Reads pasted text. A bare accession is rejected here, because the database lookup fetches it. */
export function loadText(text: string): LoadResult {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: 'empty' };
  if (ACCESSION.test(trimmed)) return { ok: false, error: 'accessionNeedsNetwork' };
  return toLoadResult(readSequenceText(text));
}

const FASTQ_NAME = /\.(fastq|fq)(\.b?gz)?$/i;
const GZIP_SUFFIX = /\.b?gz$/i;

/**
 * Decides how a file opens, before reading it whole. FASTQ never opens. A file up to `LARGE_FILE_BYTES` (after
 * inflating, for gzip) is read whole and parsed as before. A larger one opens in large-file mode when it is FASTA,
 * else the user is told to convert it.
 */
async function loadFile(
  file: File,
  handle: FileSystemFileHandle | null,
  onGenomeFailed: (error: GenomeErrorCode) => void,
): Promise<LoadResult> {
  if (FASTQ_NAME.test(file.name)) return { ok: false, error: 'rawReads' };
  const compression = await compressionOf(file);
  const kind = contentKind(await headOf(file, compression));
  if (kind === 'fastq') return { ok: false, error: 'rawReads' };
  const whole = file.size > LARGE_FILE_BYTES ? null : await readTextUpTo(file, compression, LARGE_FILE_BYTES);
  if (whole) return toLoadResult(readSequenceFile(whole, file.name.replace(GZIP_SUFFIX, '')));
  if (kind !== 'fasta') return { ok: false, error: 'tooLargeNotFasta' };
  return { ok: true, genome: openGenomeFile(file, handle, onGenomeFailed) };
}

/**
 * Loads an input and opens every record it yielded, the last one active. A large FASTA file opens as a genome tab;
 * `onGenomeFailed` hears if its index pass fails later.
 */
export async function openSequence(
  input: SequenceInput,
  onGenomeFailed: (error: GenomeErrorCode) => void = () => {},
): Promise<LoadResult> {
  if (input.kind === 'text') {
    const result = loadText(input.text);
    if (result.ok && 'records' in result) for (const record of result.records) workspace.open(record);
    return result;
  }
  try {
    const result = await loadFile(input.file, input.handle ?? null, onGenomeFailed);
    if (result.ok && 'records' in result) for (const record of result.records) workspace.open(record);
    return result;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof GenomeError && error.code === 'badGzip' ? 'badGzip' : 'readFailed',
    };
  }
}
