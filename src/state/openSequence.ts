import type { SeqRecord } from '../engine/types';
import { readSequenceFile, readSequenceText } from '../formats';
import type { ReadResult, ReadWarningCode } from '../formats/types';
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
  | 'badGzip'
  /** Bases with a few characters that are not sequence letters; `detail` lists them. */
  | 'strayCharacters';

/**
 * Something the reader did that the user might not expect: the input was split, cut short, cleaned or read in a
 * particular way. The input still opened; the UI tells the user what changed.
 */
export type LoadNoteCode =
  | ReadWarningCode
  /** The input held several records, each opened as its own tab. */
  | 'several_records'
  /** Records beyond `MAX_RECORDS_PER_INPUT` were not opened. */
  | 'records_not_opened'
  /** A record has both T and U, which no real molecule has, and was read as DNA. */
  | 'mixed_t_u';

export interface LoadNote {
  readonly code: LoadNoteCode;
  /** How many records, features or lines the note is about. */
  readonly count: number;
}

export type LoadResult =
  | {
      readonly ok: true;
      readonly records: readonly SeqRecord[];
      /** Records the file holds beyond the ones opened, or 0. */
      readonly notOpened: number;
      /** What the reader changed or decided on the way, in the order the UI lists them. Empty when nothing. */
      readonly notes: readonly LoadNote[];
    }
  /** A large FASTA file opened as a genome tab; its index builds in the background. */
  | { readonly ok: true; readonly genome: string }
  | {
      readonly ok: false;
      readonly error: LoadErrorCode;
      /** For `strayCharacters`: the offending characters, separated by spaces. */
      readonly detail?: string;
    };

/** A file with more records than this opens its first ones only, so one drop cannot flood the tab bar. */
export const MAX_RECORDS_PER_INPUT = 50;

const ACCESSION = /^[A-Z]{1,6}_?\d{5,}(\.\d+)?$/i;

const ERROR_OF_READ: Readonly<Record<string, LoadErrorCode>> = {
  empty: 'empty',
  unknown_format: 'unknownFormat',
  malformed: 'malformed',
  no_sequence: 'invalidCharacters',
};

/** True when a record read as DNA also holds U: a mix of T and U that the alphabet guess settled as DNA. */
function mixesTAndU(record: SeqRecord): boolean {
  return record.alphabet === 'dna' && record.seq.includes('U') && record.seq.includes('T');
}

/** Order of the notes: what happened to the records first, then how their contents were read. */
const NOTE_RANK: Readonly<Record<LoadNoteCode, number>> = {
  several_records: 0,
  records_not_opened: 1,
  record_skipped: 2,
  mixed_t_u: 3,
  characters_removed: 4,
  content_ignored: 5,
  trace_incomplete: 6,
  length_mismatch: 7,
  location_dropped: 8,
  location_simplified: 9,
  location_fixed: 10,
};

/** At most this many distinct stray characters are named in a message. */
const MAX_STRAY_SHOWN = 10;

/**
 * Explains text no reader took. Bases with a few other characters in them (`ATGC!!@@`) are a sequence with
 * stray characters, and the user is told which; anything else is not a format GENE_OS reads.
 */
export function explainUnreadable(text: string): LoadResult {
  const visible = text.replace(/[\s\d]/g, '');
  const letters = visible.replace(/[^A-Za-z*-]/g, '');
  const bases = letters.replace(/[^ACGTUNacgtun]/g, '').length;
  if (visible.length > 0 && letters.length / visible.length >= 0.5 && bases / letters.length >= 0.9) {
    const stray = [...new Set(visible.replace(/[A-Za-z*-]/g, ''))].slice(0, MAX_STRAY_SHOWN);
    return { ok: false, error: 'strayCharacters', detail: stray.join(' ') };
  }
  return { ok: false, error: 'unknownFormat' };
}

/**
 * `text` is the input as text, used to explain a failure: a paste that matched no format, or a file read as plain
 * sequence (by its .txt extension) that held other characters.
 */
function toLoadResult(read: ReadResult, text?: () => string): LoadResult {
  if (!read.ok) {
    const unread =
      read.error.code === 'unknown_format' || (read.format === 'raw' && read.error.code === 'malformed');
    if (unread && text) {
      const content = text();
      if (!content.includes('\0')) return explainUnreadable(content);
    }
    return { ok: false, error: ERROR_OF_READ[read.error.code] ?? 'malformed' };
  }
  // A record with no letters (a FASTA title line with nothing under it) would open as an empty tab.
  const withSequence = read.records.filter((record) => record.seq.length > 0);
  if (withSequence.length === 0) return { ok: false, error: 'invalidCharacters' };
  const records = withSequence.slice(0, MAX_RECORDS_PER_INPUT);
  const notOpened = withSequence.length - records.length;

  const counts = new Map<LoadNoteCode, number>();
  const bump = (code: LoadNoteCode, by = 1) => counts.set(code, (counts.get(code) ?? 0) + by);
  for (const warning of read.warnings) bump(warning.code);
  bump('record_skipped', read.records.length - withSequence.length);
  if (records.length > 1) bump('several_records', records.length);
  bump('records_not_opened', notOpened);
  bump('mixed_t_u', records.filter(mixesTAndU).length);
  const notes = [...counts]
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => NOTE_RANK[a] - NOTE_RANK[b])
    .map(([code, count]) => ({ code, count }));
  return { ok: true, records, notOpened, notes };
}

/** Reads pasted text. A bare accession is rejected here, because the database lookup fetches it. */
export function loadText(text: string): LoadResult {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: 'empty' };
  if (ACCESSION.test(trimmed)) return { ok: false, error: 'accessionNeedsNetwork' };
  return toLoadResult(readSequenceText(text), () => text);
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
  if (whole)
    return toLoadResult(readSequenceFile(whole, file.name.replace(GZIP_SUFFIX, '')), () =>
      new TextDecoder().decode(whole),
    );
  if (kind !== 'fasta') return { ok: false, error: 'tooLargeNotFasta' };
  return { ok: true, genome: openGenomeFile(file, handle, onGenomeFailed) };
}

/**
 * What an input's records do once they are read. The default opens one document per record; the interface passes
 * its own, which may first ask whether a file with many records should open as a group.
 */
export type OpenRecords = (records: readonly SeqRecord[], input: SequenceInput) => void | Promise<void>;

const openEach: OpenRecords = (records) => {
  for (const record of records) workspace.open(record);
};

/**
 * Loads an input and opens every record it yielded, the last one active. A large FASTA file opens as a genome tab;
 * `onGenomeFailed` hears if its index pass fails later.
 */
export async function openSequence(
  input: SequenceInput,
  onGenomeFailed: (error: GenomeErrorCode) => void = () => {},
  openRecords: OpenRecords = openEach,
): Promise<LoadResult> {
  if (input.kind === 'text') {
    const result = loadText(input.text);
    if (result.ok && 'records' in result) await openRecords(result.records, input);
    return result;
  }
  try {
    const result = await loadFile(input.file, input.handle ?? null, onGenomeFailed);
    if (result.ok && 'records' in result) await openRecords(result.records, input);
    return result;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof GenomeError && error.code === 'badGzip' ? 'badGzip' : 'readFailed',
    };
  }
}
