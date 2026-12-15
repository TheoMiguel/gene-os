import { baseMask, cleanSequence, IUPAC_DNA, reverseComplement, TEMPLATE_MASK } from '../engine/alphabet';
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

const latin1 = new TextDecoder('latin1');

/** A query's letters, upper case; throws `badQuery` when one is not an IUPAC nucleotide code. */
function iupacLetters(raw: string): string {
  const letters = cleanSequence(raw);
  if (letters.length === 0 || [...letters].some((ch) => baseMask(ch) === 0))
    throw new GenomeError('badQuery');
  return letters;
}

/**
 * A run of the sequence handed to a scan: residues from `textStart`, as bytes and as upper-case text. Hits must
 * start in `[ownedStart, ownedEnd)`. `bytes` is valid only during the call.
 */
interface Window {
  readonly sequence: number;
  readonly bytes: Uint8Array;
  readonly text: string;
  readonly textStart: number;
  readonly ownedStart: number;
  readonly ownedEnd: number;
}

interface Scan {
  /** Residues of context needed before and after the owned part. */
  readonly before: number;
  readonly after: number;
  /** Whether `run` reads `Window.text`; a scan that reads only bytes skips building it. */
  readonly usesText: boolean;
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

/** One strand of a motif: what each position accepts, and its longest run of plain bases to look for first. */
interface Needle {
  readonly strand: Strand;
  readonly masks: Uint8Array;
  readonly anchor: string;
  readonly anchorAt: number;
}

/** Shortest plain-base run worth looking for with `indexOf`; a motif without one is scanned position by position. */
const MIN_ANCHOR = 4;

function needleOf(strand: Strand, letters: string): Needle {
  let anchor = '';
  let anchorAt = 0;
  for (const run of letters.matchAll(/[ACGT]+/g))
    if (run[0].length > anchor.length) {
      anchor = run[0];
      anchorAt = run.index;
    }
  return { strand, masks: Uint8Array.from(letters, (ch) => baseMask(ch)), anchor, anchorAt };
}

/**
 * The engine's motif rule, with the same results as `searchSequence` in `motif` mode: a pattern letter accepts a
 * template letter that is a plain base it stands for, on both strands, and a pattern equal to its reverse
 * complement is reported once. Candidates come from `indexOf` on the motif's longest plain run, which is far faster
 * than testing every position.
 */
function motifScan(query: MotifQuery): Scan {
  const pattern = iupacLetters(query.pattern).replaceAll('U', 'T');
  const reverse = reverseComplement(pattern);
  const needles = [needleOf(1, pattern), ...(reverse === pattern ? [] : [needleOf(-1, reverse)])];
  const anchored = needles.every((needle) => needle.anchor.length >= MIN_ANCHOR);
  const m = pattern.length;
  const matches = new Capper<MotifHit>(query.maxHits);

  const template = TEMPLATE_MASK;
  const matchesAt = (text: string, needle: Needle, at: number) => {
    for (let j = 0; j < m; j++)
      if (((needle.masks[j] as number) & (template[text.charCodeAt(at + j)] as number)) === 0) return false;
    return true;
  };

  return {
    before: 0,
    after: m - 1,
    usesText: true,
    run({ sequence, text, textStart }) {
      // The text reaches only m - 1 residues past the owned part, so every match found starts in it.
      const found: MotifHit[] = [];
      const add = (strand: Strand, at: number) =>
        found.push({ sequence, start: textStart + at, end: textStart + at + m, strand });
      if (anchored) {
        for (const needle of needles)
          for (let at = text.indexOf(needle.anchor); at >= 0; at = text.indexOf(needle.anchor, at + 1)) {
            const start = at - needle.anchorAt;
            if (start >= 0 && start + m <= text.length && matchesAt(text, needle, start))
              add(needle.strand, start);
          }
      } else {
        for (const hit of searchSequence(text, pattern, { mode: 'motif', maxHits: Number.MAX_SAFE_INTEGER })
          .hits)
          add(hit.strand, hit.start);
      }
      found.sort((a, b) => a.start - b.start || b.strand - a.strand);
      for (const hit of found) matches.add(hit);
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

/** Longest 3' word looked up per position: 4^10 entries of one byte. Longer exact ends are checked by the scanner. */
const MAX_WORD = 10;

/** 2-bit code of a plain base in either case; -1 for anything else. */
const BASE_CODE = Int8Array.from({ length: 256 }, (_, b) =>
  'ACGT'.indexOf(String.fromCharCode(b).toUpperCase()),
);

interface PreparedPrimer {
  readonly role: PrimerRole;
  readonly seq: string;
  /** Length of the 3' word looked up; 0 when the end is too degenerate to look up. */
  readonly word: number;
  /** The plain words the 3' end stands for, or null: the primer is then tried at every position. */
  readonly plain: readonly string[] | null;
}

function preparePrimer(role: PrimerRole, seq: string, exactThreePrime: number): PreparedPrimer {
  const word = Math.min(Math.max(0, exactThreePrime), seq.length, MAX_WORD);
  const plain = word > 0 ? expandWord(seq.slice(seq.length - word)) : null;
  return { role, seq, word: plain ? word : 0, plain };
}

const wordCode = (word: string) => [...word].reduce((code, ch) => code * 4 + 'ACGT'.indexOf(ch), 0);

/**
 * The 3' words of the primers that share one word length, in one table so a single pass over the bytes finds all
 * of them. Per word code, bit `2i` marks primer `i` on strand 1 (the word reads like its 3' end) and bit `2i + 1`
 * on strand -1 (its reverse complement).
 */
interface WordFinder {
  readonly word: number;
  readonly table: Uint8Array;
  readonly primers: readonly number[];
}

function wordFinders(primers: readonly PreparedPrimer[]): WordFinder[] {
  const lengths = [...new Set(primers.filter((p) => p.plain).map((p) => p.word))];
  return lengths.map((word) => {
    const table = new Uint8Array(1 << (2 * word));
    const members = primers.flatMap((p, i) => (p.plain && p.word === word ? [i] : []));
    for (const i of members)
      for (const w of primers[i]?.plain ?? []) {
        table[wordCode(w)] = (table[wordCode(w)] as number) | (1 << (2 * i));
        const rc = reverseComplement(w);
        table[wordCode(rc)] = (table[wordCode(rc)] as number) | (2 << (2 * i));
      }
    return { word, table, primers: members };
  });
}

/**
 * Calls `visit(primer, strand, t)` for every template index `t` of the owned part where a primer's 3' word lies in
 * the template, found by one rolling 2-bit pass over the bytes.
 */
function forEachCandidate(
  finder: WordFinder,
  window: Window,
  visit: (primer: number, strand: Strand, t: number) => void,
) {
  const first = window.ownedStart - window.textStart;
  const last = window.ownedEnd - window.textStart;
  const { table, word } = finder;
  // A word ending at `e` gives strand 1 its 3' base at `e` and strand -1 its 3' base at `e - word + 1`.
  const bytes = window.bytes;
  const codes = BASE_CODE;
  const mask = (1 << (2 * word)) - 1;
  const stop = Math.min(bytes.length, last + word - 1);
  let code = 0;
  let run = 0;
  for (let e = Math.max(0, first - word + 1); e < stop; e++) {
    const c = codes[bytes[e] as number] as number;
    if (c < 0) {
      run = 0;
      continue;
    }
    code = ((code << 2) | c) & mask;
    if (++run < word) continue;
    const hit = table[code] as number;
    if (hit === 0) continue;
    const start = e - word + 1;
    for (const i of finder.primers) {
      if ((hit >> (2 * i)) & 1 && e >= first && e < last) visit(i, 1, e);
      if ((hit >> (2 * i + 1)) & 1 && start >= first && start < last) visit(i, -1, start);
    }
  }
}

interface Site extends BindingHit {
  /** Template index the primer's 3' base pairs with. */
  readonly threePrime: number;
}

function primerScan(query: PrimerPairQuery): Scan {
  const primers = (['forward', 'reverse'] as const).map((role) =>
    preparePrimer(role, iupacLetters(query[role]), query.exactThreePrime),
  );
  const lengthOf = { forward: primers[0]?.seq.length ?? 0, reverse: primers[1]?.seq.length ?? 0 };
  const finders = wordFinders(primers);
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
    usesText: false,
    run(window) {
      const found: Site[] = [];
      const scanners: BindingScanner[] = primers.map((primer) =>
        bindingScanner(
          { id: primer.role, name: primer.role, seq: primer.seq },
          window.bytes,
          'linear',
          options,
        ),
      );
      const tryAt = (i: number, strand: Strand, t: number) => {
        const site = scanners[i]?.siteAt(strand, t);
        if (site)
          found.push({
            primer: (primers[i] as PreparedPrimer).role,
            sequence: window.sequence,
            start: window.textStart + site.span.start,
            end: window.textStart + site.span.end,
            strand,
            mismatches: site.mismatches,
            threePrime: window.textStart + t,
          });
      };
      for (const finder of finders) forEachCandidate(finder, window, tryAt);
      primers.forEach((primer, i) => {
        if (primer.plain) return;
        for (let t = window.ownedStart - window.textStart; t < window.ownedEnd - window.textStart; t++) {
          tryAt(i, 1, t);
          tryAt(i, -1, t);
        }
      });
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
      buffer.set(chunk.subarray(k, stop), this.filled);
      this.filled += stop - k;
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
    const bytes = this.buffer.subarray(textStart - this.bufferStart, textEnd - this.bufferStart);
    const text = this.scan.usesText ? latin1.decode(bytes).toUpperCase() : '';
    this.scan.run({ sequence: this.sequence, bytes, text, textStart, ownedStart: this.owned, ownedEnd });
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
