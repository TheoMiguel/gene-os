import type { Strand } from '../engine/types';

/**
 * Large-file mode. A FASTA file above `LARGE_FILE_BYTES` is never read whole: a worker streams it once to build a
 * small index, regions are read by byte offset, and searches stream it again in chunks. Coordinates are 0-based
 * and half-open, like the rest of the engine; only the interface shows 1-based positions.
 */

/** Files above this size never take the whole-file path. */
export const LARGE_FILE_BYTES = 100 * 1024 * 1024;

/** Longest region that opens as a sequence tab, in bases. */
export const MAX_REGION_BASES = 10_000_000;

/** GC chart bins per sequence (fewer for a sequence shorter than this many bases). */
export const GC_BINS = 128;
/** A bin value is round(GC fraction * GC_BIN_SCALE). */
export const GC_BIN_SCALE = 250;
/** Bin value of a bin with no A, C, G or T (all N). */
export const GC_BIN_EMPTY = 255;

export type Compression = 'none' | 'gzip';

/** One sequence of the file: what samtools writes to a `.fai` line, plus composition and a GC profile. */
export interface GenomeSequence {
  /** First word of the title line. */
  readonly name: string;
  /** The title after the name. */
  readonly description: string;
  /** Residues, every byte of the sequence lines except line ends. */
  readonly length: number;
  /** G and C, either case. */
  readonly gc: number;
  /** N, either case. */
  readonly n: number;
  /** Lower-case residues: soft-masked repeats. */
  readonly softMasked: number;
  /** Byte offset of the first residue in the uncompressed file. */
  readonly offset: number;
  /** Residues per full line. */
  readonly lineBases: number;
  /** Bytes per full line, line end included. */
  readonly lineBytes: number;
  /**
   * True when every line but the last holds `lineBases` residues and ends the same way, so a position maps to a
   * byte offset by arithmetic. False sequences are read by counting residues from `offset`.
   */
  readonly regular: boolean;
  /** GC per bin along the sequence, scaled by `GC_BIN_SCALE`; `GC_BIN_EMPTY` for a bin of only N. */
  readonly gcBins: Uint8Array;
}

export interface GenomeTotals {
  readonly sequences: number;
  readonly length: number;
  readonly gc: number;
  readonly n: number;
  readonly softMasked: number;
}

export interface GenomeIndex {
  readonly sequences: readonly GenomeSequence[];
  readonly totals: GenomeTotals;
  readonly compression: Compression;
  /** Size of the FASTA text after decompression. */
  readonly uncompressedBytes: number;
}

/** What identifies the user's file across sessions. A reconnected file must match name and size. */
export interface FileIdentity {
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
}

/** A region of one sequence, 0-based half-open. */
export interface GenomeRegion {
  readonly sequence: number;
  readonly start: number;
  readonly end: number;
}

/** A motif or text query over the whole genome. */
export interface MotifQuery {
  readonly kind: 'motif';
  /** IUPAC letters, searched on both strands. */
  readonly pattern: string;
  readonly maxHits: number;
}

/** A primer pair: where each primer binds, and every product on one sequence. */
export interface PrimerPairQuery {
  readonly kind: 'primers';
  readonly forward: string;
  readonly reverse: string;
  /** Mismatches allowed in the annealed part (the PCR engine's rule). */
  readonly maxMismatches: number;
  /** 3'-terminal bases that must match exactly. */
  readonly exactThreePrime: number;
  /** Longest product, bp. */
  readonly maxProductLength: number;
  readonly maxHits: number;
}

export type GenomeQuery = MotifQuery | PrimerPairQuery;

export interface MotifHit {
  readonly sequence: number;
  readonly start: number;
  readonly end: number;
  readonly strand: Strand;
}

export interface BindingHit {
  readonly primer: 'forward' | 'reverse';
  readonly sequence: number;
  /** Template span the annealed part covers. */
  readonly start: number;
  readonly end: number;
  readonly strand: Strand;
  readonly mismatches: number;
}

export interface ProductHit {
  readonly sequence: number;
  /** From the forward primer's 5' annealed base to the reverse primer's 5' annealed base. */
  readonly start: number;
  readonly end: number;
  /** Full product length, primer tails included. */
  readonly length: number;
  readonly forward: 'forward' | 'reverse';
  readonly reverse: 'forward' | 'reverse';
}

/** Hits kept up to the cap; `total` counts every match. */
export interface Capped<T> {
  readonly hits: readonly T[];
  readonly total: number;
}

export type GenomeSearchResult =
  | { readonly kind: 'motif'; readonly matches: Capped<MotifHit> }
  | {
      readonly kind: 'primers';
      readonly sites: Capped<BindingHit>;
      readonly products: Capped<ProductHit>;
    };

/** Bytes of the file read so far against its size. */
export interface Progress {
  readonly done: number;
  readonly total: number;
}

/** Main thread to genome worker. The File crosses by structured clone; its bytes stay on disk. */
export type GenomeRequest =
  | { readonly type: 'index'; readonly file: File }
  | {
      readonly type: 'region';
      readonly file: File;
      readonly compression: Compression;
      readonly entry: GenomeSequence;
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly type: 'search';
      readonly file: File;
      readonly index: GenomeIndex;
      readonly query: GenomeQuery;
    };

export interface GenomeResults {
  readonly index: GenomeIndex;
  /** Upper-case residues of the region, one byte each. */
  readonly region: Uint8Array;
  readonly search: GenomeSearchResult;
}

export type ResultOfRequest<R extends GenomeRequest> = GenomeResults[R['type']];

/** Genome worker to main thread. */
export type GenomeResponse =
  | { readonly type: 'progress'; readonly progress: Progress }
  | { readonly type: 'done'; readonly value: unknown }
  | { readonly type: 'failed'; readonly error: GenomeErrorCode };

/** Why a genome job failed. The interface translates each code. */
export type GenomeErrorCode = 'notFasta' | 'badGzip' | 'readFailed' | 'badQuery';

export class GenomeError extends Error {
  constructor(readonly code: GenomeErrorCode) {
    super(code);
  }
}
