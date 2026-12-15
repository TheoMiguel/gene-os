import { FastaScanner, type FastaSink, splitTitle } from './scan';
import {
  type Compression,
  GC_BIN_EMPTY,
  GC_BIN_SCALE,
  GC_BINS,
  type GenomeIndex,
  type GenomeSequence,
  type GenomeTotals,
} from './types';

const byteTable = (letters: string) => {
  const table = new Uint8Array(256);
  for (const ch of letters) table[ch.charCodeAt(0)] = 1;
  return table;
};
const IS_GC = byteTable('GCgc');
const IS_ACGT = byteTable('ACGTacgt');

/** One sequence while its lines arrive. */
class SequenceBuilder {
  readonly histogram = new Float64Array(256);
  length = 0;
  offset = -1;
  lineBases = 0;
  lineBytes = 0;
  regular = true;
  /** A line shorter than `lineBases` was seen: it must be the last one. */
  private sawShort = false;
  /** GC profile: blocks of `blockSize` residues, merged in pairs when they reach 2 * GC_BINS. */
  private blockSize = 1;
  private blocks = 0;
  private filled = 0;
  private readonly blockGc = new Float64Array(2 * GC_BINS);
  private readonly blockAcgt = new Float64Array(2 * GC_BINS);

  constructor(
    readonly name: string,
    readonly description: string,
    readonly titleEnd: number,
  ) {}

  residues(chunk: Uint8Array, from: number, to: number, at: number): void {
    if (this.offset < 0) this.offset = at;
    const histogram = this.histogram;
    let k = from;
    while (k < to) {
      const stop = Math.min(to, k + (this.blockSize - this.filled));
      let gc = 0;
      let acgt = 0;
      for (let j = k; j < stop; j++) {
        const b = chunk[j] as number;
        histogram[b] = (histogram[b] as number) + 1;
        gc += IS_GC[b] as number;
        acgt += IS_ACGT[b] as number;
      }
      const block = this.blocks;
      this.blockGc[block] = (this.blockGc[block] as number) + gc;
      this.blockAcgt[block] = (this.blockAcgt[block] as number) + acgt;
      this.filled += stop - k;
      k = stop;
      if (this.filled === this.blockSize) this.nextBlock();
    }
    this.length += to - from;
  }

  private nextBlock(): void {
    this.filled = 0;
    this.blocks++;
    if (this.blocks < 2 * GC_BINS) return;
    for (let j = 0; j < GC_BINS; j++) {
      this.blockGc[j] = (this.blockGc[2 * j] as number) + (this.blockGc[2 * j + 1] as number);
      this.blockAcgt[j] = (this.blockAcgt[2 * j] as number) + (this.blockAcgt[2 * j + 1] as number);
    }
    this.blockGc.fill(0, GC_BINS);
    this.blockAcgt.fill(0, GC_BINS);
    this.blocks = GC_BINS;
    this.blockSize *= 2;
  }

  lineEnd(residues: number, bytes: number, terminated: boolean): void {
    if (residues === 0) {
      if (this.lineBases > 0) this.sawShort = true;
      return;
    }
    if (this.sawShort) this.regular = false;
    if (this.lineBases === 0) {
      this.lineBases = residues;
      this.lineBytes = bytes;
      return;
    }
    const sameEnd = !terminated || bytes - residues === this.lineBytes - this.lineBases;
    if (!sameEnd || residues > this.lineBases) this.regular = false;
    else if (residues < this.lineBases || !terminated) this.sawShort = true;
  }

  build(): GenomeSequence {
    const count = (letters: string) =>
      [...letters].reduce((sum, ch) => sum + (this.histogram[ch.charCodeAt(0)] as number), 0);
    let softMasked = 0;
    for (let b = 97; b <= 122; b++) softMasked += this.histogram[b] as number;
    return {
      name: this.name,
      description: this.description,
      length: this.length,
      gc: count('GCgc'),
      n: count('Nn'),
      softMasked,
      offset: this.offset < 0 ? this.titleEnd : this.offset,
      lineBases: this.lineBases,
      lineBytes: this.lineBytes,
      regular: this.regular,
      gcBins: this.bins(),
    };
  }

  private bins(): Uint8Array {
    const blocks = this.blocks + (this.filled > 0 ? 1 : 0);
    const count = Math.min(GC_BINS, blocks);
    const gc = new Float64Array(count);
    const acgt = new Float64Array(count);
    for (let j = 0; j < blocks; j++) {
      const bin = Math.floor((j * count) / blocks);
      gc[bin] = (gc[bin] as number) + (this.blockGc[j] as number);
      acgt[bin] = (acgt[bin] as number) + (this.blockAcgt[j] as number);
    }
    return Uint8Array.from(gc, (value, bin) => {
      const total = acgt[bin] as number;
      return total === 0 ? GC_BIN_EMPTY : Math.round((value / total) * GC_BIN_SCALE);
    });
  }
}

/**
 * Builds a genome index from FASTA bytes pushed in any chunking: `push` each chunk, then `finish`. Memory stays
 * at one small builder per sequence, whatever the file size.
 */
export class FastaIndexer implements FastaSink {
  private readonly scanner = new FastaScanner(this);
  private readonly sequences: GenomeSequence[] = [];
  private current: SequenceBuilder | null = null;
  private bytes = 0;

  push(chunk: Uint8Array): void {
    this.bytes += chunk.length;
    this.scanner.push(chunk);
  }

  title(text: string, next: number): void {
    this.close();
    const { name, description } = splitTitle(text);
    this.current = new SequenceBuilder(name, description, next);
  }

  residues(chunk: Uint8Array, from: number, to: number, at: number): void {
    this.current?.residues(chunk, from, to, at);
  }

  lineEnd(residues: number, bytes: number, terminated: boolean): void {
    this.current?.lineEnd(residues, bytes, terminated);
  }

  /** The finished index, or null when the bytes are not FASTA: text before the first title, or no title. */
  finish(compression: Compression): GenomeIndex | null {
    this.scanner.finish();
    this.close();
    if (!this.scanner.sawTitle || this.scanner.sawContentBeforeTitle) return null;
    return {
      sequences: this.sequences,
      totals: totalsOf(this.sequences),
      compression,
      uncompressedBytes: this.bytes,
    };
  }

  private close(): void {
    if (this.current) this.sequences.push(this.current.build());
    this.current = null;
  }
}

export function totalsOf(sequences: readonly GenomeSequence[]): GenomeTotals {
  const totals = { sequences: sequences.length, length: 0, gc: 0, n: 0, softMasked: 0 };
  for (const s of sequences) {
    totals.length += s.length;
    totals.gc += s.gc;
    totals.n += s.n;
    totals.softMasked += s.softMasked;
  }
  return totals;
}

/** Indexes a whole FASTA text given as chunks. For tests and small inputs. */
export function indexChunks(
  chunks: Iterable<Uint8Array>,
  compression: Compression = 'none',
): GenomeIndex | null {
  const indexer = new FastaIndexer();
  for (const chunk of chunks) indexer.push(chunk);
  return indexer.finish(compression);
}
