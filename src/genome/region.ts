import type { SeqRecord } from '../engine/types';
import type { GenomeRegion, GenomeSequence } from './types';

const LF = 10;
const CR = 13;

/** Byte offset of residue `position` of a sequence with regular lines (the samtools `.fai` arithmetic). */
export function residueOffset(entry: GenomeSequence, position: number): number {
  const line = Math.floor(position / entry.lineBases);
  return entry.offset + line * entry.lineBytes + (position - line * entry.lineBases);
}

/**
 * Where reading residues `[start, end)` of `entry` begins and how far it may go in the uncompressed stream. A
 * regular sequence maps both ends by arithmetic; an irregular one is read from its first residue, counting.
 */
export function regionByteRange(
  entry: GenomeSequence,
  start: number,
  end: number,
): { from: number; to: number } {
  if (entry.regular && entry.lineBases > 0)
    return { from: residueOffset(entry, start), to: residueOffset(entry, end - 1) + 1 };
  return { from: entry.offset, to: Number.POSITIVE_INFINITY };
}

/**
 * Collects the residues of one region from the uncompressed stream, upper case. Push chunks with their stream
 * offset in order; chunks before the region are skipped. `done` turns true once every residue arrived.
 */
export class RegionReader {
  readonly from: number;
  readonly to: number;
  private readonly bytes: Uint8Array;
  private skip: number;
  private filled = 0;

  constructor(entry: GenomeSequence, start: number, end: number) {
    const range = regionByteRange(entry, start, end);
    this.from = range.from;
    this.to = range.to;
    this.skip = entry.regular && entry.lineBases > 0 ? 0 : start;
    this.bytes = new Uint8Array(end - start);
  }

  get done(): boolean {
    return this.filled === this.bytes.length;
  }

  /** `chunk` starts at stream offset `at`. */
  push(chunk: Uint8Array, at: number): void {
    const out = this.bytes;
    const begin = Math.max(0, this.from - at);
    const stop = Math.min(chunk.length, this.to - at);
    for (let k = begin; k < stop && this.filled < out.length; k++) {
      const b = chunk[k] as number;
      if (b === LF || b === CR) continue;
      if (this.skip > 0) {
        this.skip--;
        continue;
      }
      out[this.filled++] = b >= 97 && b <= 122 ? b - 32 : b;
    }
  }

  /** The residues; call when `done`. */
  result(): Uint8Array {
    return this.done ? this.bytes : this.bytes.subarray(0, this.filled);
  }
}

const grouped = (value: number) => value.toLocaleString('en-US');

/** `chr1:1,000,001-2,000,000`: the region's name, 1-based and inclusive. */
export function regionName(entry: GenomeSequence, region: GenomeRegion): string {
  return `${entry.name}:${grouped(region.start + 1)}-${grouped(region.end)}`;
}

const latin1 = new TextDecoder('latin1');

/** A linear DNA record for a region, so every sequence view opens it like any other record. */
export function regionRecord(entry: GenomeSequence, region: GenomeRegion, residues: Uint8Array): SeqRecord {
  const name = regionName(entry, region);
  return {
    id: name,
    name,
    description: entry.description ? `${name} ${entry.description}` : name,
    alphabet: 'dna',
    topology: 'linear',
    seq: latin1.decode(residues),
    features: [],
    metadata: { sourceFormat: 'fasta' },
  };
}

/** A region of `length` residues around `[start, end)`, centred on it and clamped to the sequence. */
export function regionAround(
  entry: GenomeSequence,
  sequence: number,
  start: number,
  end: number,
  flank: number,
  maxLength: number,
): GenomeRegion {
  const from = Math.max(0, start - flank);
  const to = Math.min(entry.length, end + flank, from + maxLength);
  return { sequence, start: from, end: to };
}

export type RegionCheck =
  | { readonly ok: true; readonly region: GenomeRegion }
  | { readonly ok: false; readonly error: 'unknown' | 'invalid' | 'tooLong' };

/** A typed position: digits, with group separators (`1,000,001`, `1 000 001`) allowed. */
export function parsePosition(text: string): number | null {
  const digits = text.replace(/[\s,_']/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/**
 * Checks a region the user typed: a sequence name and 1-based inclusive positions. Returns the 0-based half-open
 * region, or why it cannot open.
 */
export function checkRegion(
  sequences: readonly GenomeSequence[],
  indexOfName: ReadonlyMap<string, number>,
  name: string,
  startText: string,
  endText: string,
  maxLength: number,
): RegionCheck {
  const sequence = indexOfName.get(name.trim());
  const entry = sequence === undefined ? undefined : sequences[sequence];
  if (sequence === undefined || !entry) return { ok: false, error: 'unknown' };
  const start = parsePosition(startText);
  const end = parsePosition(endText);
  if (start === null || end === null || start < 1 || end > entry.length || start > end)
    return { ok: false, error: 'invalid' };
  if (end - start + 1 > maxLength) return { ok: false, error: 'tooLong' };
  return { ok: true, region: { sequence, start: start - 1, end } };
}
