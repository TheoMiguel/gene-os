import { baseMask, cleanSequence, IUPAC_DNA, reverseComplement } from '../engine/alphabet';
import { type BindingScanner, bindingScanner } from '../engine/pcr';
import { searchSequence } from '../engine/search';
import type { Strand } from '../engine/types';
import { FastaScanner, type FastaSink } from './scan';
import {
  type BindingHit,
  GenomeError,
  type GenomeQuery,
  type GenomeSearchResult,
  type MotifHit,
  type MotifQuery,
  type PrimerPairQuery,
  type ProductHit,
} from './types';

/** Residues scanned at once. Each scan also sees a little context on either side, so no match is cut. */
export const SEARCH_CHUNK_RESIDUES = 4_000_000;

const UPPER = Uint8Array.from({ length: 256 }, (_, b) => (b >= 97 && b <= 122 ? b - 32 : b));
const latin1 = new TextDecoder('latin1');

/** A query's letters, upper case; throws `badQuery` when one is not an IUPAC nucleotide code. */
function iupacLetters(raw: string): string {
  const letters = cleanSequence(raw);
  if (letters.length === 0 || [...letters].some((ch) => baseMask(ch) === 0))
    throw new GenomeError('badQuery');
  return letters;
}

/** A run of the sequence handed to a scan: the residues `text` start at `textStart`; hits must start in `owned`. */
interface Window {
  readonly sequence: number;
  readonly text: string;
  readonly textStart: number;
  readonly ownedStart: number;
  readonly ownedEnd: number;
}

interface Scan {
  /** Residues of context needed before and after the owned part. */
  readonly before: number;
  readonly after: number;
  run(window: Window): void;
  /** A sequence ended. */
  endSequence(): void;
  result(): GenomeSearchResult;
}

class Capper<T> {
  readonly hits: T[] = [];
  total = 0;
  constructor(private readonly cap: number) {}
  add(hit: T): void {
    this.total++;
    if (this.hits.length < this.cap) this.hits.push(hit);
  }
  done() {
    return { hits: this.hits, total: this.total };
  }
}

function motifScan(query: MotifQuery): Scan {
  const pattern = iupacLetters(query.pattern);
  // Plain bases need no IUPAC matching: the text search finds the same hits much faster.
  const mode = /^[ACGT]+$/.test(pattern) ? 'text' : 'motif';
  const matches = new Capper<MotifHit>(query.maxHits);
  return {
    before: 0,
    after: pattern.length - 1,
    run({ sequence, text, textStart }) {
      // The text reaches only `pattern.length - 1` residues past the owned part, so every match starts in it.
      const found = searchSequence(text, pattern, {
        mode,
        bothStrands: true,
        maxHits: Math.max(0, query.maxHits - matches.hits.length),
      });
      for (const hit of found.hits)
        matches.add({
          sequence,
          start: textStart + hit.start,
          end: textStart + hit.start + hit.length,
          strand: hit.strand,
        });
      matches.total += found.total - found.hits.length;
    },
    endSequence() {},
    result: () => ({ kind: 'motif', matches: matches.done() }),
  };
}

/** Plain-base words an IUPAC word stands for, or null when there are too many or it holds N. */
function expandWord(word: string, limit = 64): string[] | null {
  let words = [''];
  for (const ch of word) {
    if (ch === 'N') return null;
    const bases = IUPAC_DNA[ch === 'U' ? 'T' : ch];
    if (!bases) return null;
    words = words.flatMap((w) => [...bases].map((b) => w + b));
    if (words.length > limit) return null;
  }
  return words;
}

type PrimerRole = 'forward' | 'reverse';

interface PreparedPrimer {
  readonly role: PrimerRole;
  readonly seq: string;
  /** Top-strand words the template must hold where the 3' end pairs, per strand; null tries every position. */
  readonly anchors: Readonly<Record<'1' | '-1', readonly string[] | null>>;
  readonly exact: number;
}

/** Template positions where a primer's 3' base may pair: at the anchors, or everywhere. */
function* candidates(primer: PreparedPrimer, strand: Strand, window: Window): Generator<number> {
  const first = window.ownedStart - window.textStart;
  const last = window.ownedEnd - window.textStart;
  const anchors = primer.anchors[strand === 1 ? '1' : '-1'];
  if (!anchors) {
    for (let t = first; t < last; t++) yield t;
    return;
  }
  // Strand 1 pairs its 3' base with the anchor's last residue, strand -1 with its first.
  const shift = strand === 1 ? primer.exact - 1 : 0;
  for (const anchor of anchors)
    for (let at = window.text.indexOf(anchor, Math.max(0, first - shift)); at >= 0; ) {
      const t = at + shift;
      if (t >= last) break;
      yield t;
      at = window.text.indexOf(anchor, at + 1);
    }
}

interface Site extends BindingHit {
  /** Template index the primer's 3' base pairs with. */
  readonly threePrime: number;
}

function primerScan(query: PrimerPairQuery): Scan {
  const primers: PreparedPrimer[] = (['forward', 'reverse'] as const).map((role) => {
    const seq = iupacLetters(query[role]);
    const exact = Math.min(Math.max(0, query.exactThreePrime), seq.length);
    const words = exact > 0 ? expandWord(seq.slice(seq.length - exact)) : null;
    return {
      role,
      seq,
      exact,
      anchors: { '1': words, '-1': words?.map((word) => reverseComplement(word)) ?? null },
    };
  });
  const lengthOf = { forward: primers[0]?.seq.length ?? 0, reverse: primers[1]?.seq.length ?? 0 };
  const context = Math.max(lengthOf.forward, lengthOf.reverse);
  const options = { maxMismatches: query.maxMismatches, exactThreePrime: query.exactThreePrime };
  const sites = new Capper<BindingHit>(query.maxHits);
  const products = new Capper<ProductHit>(query.maxHits);
  /** Forward-facing sites close enough to pair with a later reverse-facing one. */
  let open: Site[] = [];

  const pair = (reverse: Site) => {
    open = open.filter((forward) => reverse.start - forward.end <= query.maxProductLength);
    for (const forward of open) {
      if (forward.end > reverse.start) continue;
      const length = lengthOf[forward.primer] + (reverse.start - forward.end) + lengthOf[reverse.primer];
      if (length > query.maxProductLength) continue;
      products.add({
        sequence: reverse.sequence,
        start: forward.start,
        end: reverse.end,
        length,
        forward: forward.primer,
        reverse: reverse.primer,
      });
    }
  };

  return {
    before: context,
    after: context,
    run(window) {
      const found: Site[] = [];
      for (const primer of primers) {
        const scanner: BindingScanner = bindingScanner(
          { id: primer.role, name: primer.role, seq: primer.seq },
          window.text,
          'linear',
          options,
        );
        for (const strand of [1, -1] as const)
          for (const t of candidates(primer, strand, window)) {
            const site = scanner.siteAt(strand, t);
            if (!site) continue;
            found.push({
              primer: primer.role,
              sequence: window.sequence,
              start: window.textStart + site.span.start,
              end: window.textStart + site.span.end,
              strand,
              mismatches: site.mismatches,
              threePrime: window.textStart + t,
            });
          }
      }
      found.sort((a, b) => a.threePrime - b.threePrime || b.strand - a.strand);
      for (const { threePrime: _, ...hit } of found) sites.add(hit);
      for (const site of found) {
        if (site.strand === 1) open.push(site);
        else pair(site);
      }
    },
    endSequence() {
      open = [];
    },
    result: () => ({ kind: 'primers', sites: sites.done(), products: products.done() }),
  };
}

/**
 * Searches a FASTA stream for a motif or a primer pair. Push the text in any chunking, then `finish`. Residues
 * are scanned `chunkResidues` at a time with enough context on each side that a match across a chunk edge is
 * found exactly once; a chunk never spans two sequences. Memory stays at one chunk.
 */
export class GenomeSearch implements FastaSink {
  private readonly scanner = new FastaScanner(this);
  private readonly scan: Scan;
  private readonly buffer: Uint8Array;
  private sequence = -1;
  /** Sequence position of `buffer[0]`. */
  private bufferStart = 0;
  private filled = 0;
  /** Start of the next owned part. */
  private owned = 0;

  constructor(
    query: GenomeQuery,
    private readonly chunkResidues = SEARCH_CHUNK_RESIDUES,
  ) {
    this.scan = query.kind === 'motif' ? motifScan(query) : primerScan(query);
    this.buffer = new Uint8Array(chunkResidues + this.scan.before + this.scan.after);
  }

  push(chunk: Uint8Array): void {
    this.scanner.push(chunk);
  }

  finish(): GenomeSearchResult {
    this.scanner.finish();
    this.flush();
    return this.scan.result();
  }

  title(): void {
    this.flush();
    this.sequence++;
    this.bufferStart = 0;
    this.filled = 0;
    this.owned = 0;
  }

  residues(chunk: Uint8Array, from: number, to: number): void {
    if (this.sequence < 0) return;
    const buffer = this.buffer;
    let k = from;
    while (k < to) {
      const stop = Math.min(to, k + buffer.length - this.filled);
      let filled = this.filled;
      for (let j = k; j < stop; j++) buffer[filled++] = UPPER[chunk[j] as number] as number;
      this.filled = filled;
      k = stop;
      if (this.filled === buffer.length) this.runOwned(false);
    }
  }

  lineEnd(): void {}

  /** Scans the next owned part; at the end of a sequence, whatever is left. */
  private runOwned(last: boolean): void {
    const end = this.bufferStart + this.filled;
    const ownedEnd = last ? end : this.owned + this.chunkResidues;
    if (ownedEnd <= this.owned) return;
    const textStart = Math.max(this.bufferStart, this.owned - this.scan.before);
    const textEnd = last ? end : Math.min(end, ownedEnd + this.scan.after);
    const text = latin1.decode(
      this.buffer.subarray(textStart - this.bufferStart, textEnd - this.bufferStart),
    );
    this.scan.run({ sequence: this.sequence, text, textStart, ownedStart: this.owned, ownedEnd });
    this.owned = ownedEnd;
    const keepFrom = Math.max(this.bufferStart, this.owned - this.scan.before);
    const drop = keepFrom - this.bufferStart;
    this.buffer.copyWithin(0, drop, this.filled);
    this.filled -= drop;
    this.bufferStart = keepFrom;
  }

  private flush(): void {
    if (this.sequence < 0) return;
    this.runOwned(true);
    this.scan.endSequence();
  }
}
