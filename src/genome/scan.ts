/** Receives the parts of a FASTA stream in file order. Offsets are absolute byte offsets in the stream. */
export interface FastaSink {
  /** A title line ended. `text` is the line after `>`; `next` is the offset just after the line end. */
  title(text: string, next: number): void;
  /** Residue bytes `chunk[from, to)` of the current sequence line, never a line end. `at` is the offset of `from`. */
  residues(chunk: Uint8Array, from: number, to: number, at: number): void;
  /**
   * A sequence line ended. `residues` and `bytes` count the whole line, `bytes` with its line end. `terminated` is
   * false for a last line with no line end.
   */
  lineEnd(residues: number, bytes: number, terminated: boolean): void;
}

const LF = 10;
const CR = 13;
const GT = 62;
/** Title text kept per line; a longer title is cut. */
const MAX_TITLE_BYTES = 64 * 1024;

type Mode = 'preamble' | 'title' | 'sequence';

/**
 * Splits a FASTA byte stream into titles, residue runs and line ends, whatever the chunk boundaries: a chunk may end
 * inside a title, a line or a CR LF pair. A residue is any byte except LF and CR, as in samtools. Lines before the
 * first title are skipped; `sawContentBeforeTitle` says whether any of them held more than white space.
 */
export class FastaScanner {
  /** Offset just after the last byte pushed. */
  private offset = 0;
  /** Offset of the first byte of the chunk being scanned. */
  private base = 0;
  private lineStart = true;
  private mode: Mode = 'preamble';
  private titleBytes: Uint8Array[] = [];
  private titleLength = 0;
  private lineResidues = 0;
  private lineBytes = 0;
  sawContentBeforeTitle = false;
  sawTitle = false;

  constructor(private readonly sink: FastaSink) {}

  push(chunk: Uint8Array): void {
    const n = chunk.length;
    const hasCr = chunk.indexOf(CR) >= 0;
    this.base = this.offset;
    this.offset += n;
    let i = 0;
    while (i < n) {
      if (this.lineStart) {
        this.lineStart = false;
        if (chunk[i] === GT) {
          this.mode = 'title';
          this.sawTitle = true;
          this.titleBytes = [];
          this.titleLength = 0;
          i++;
          continue;
        }
        this.lineResidues = 0;
        this.lineBytes = 0;
      }
      const newline = chunk.indexOf(LF, i);
      const end = newline < 0 ? n : newline;
      if (this.mode === 'title') this.addTitle(chunk, i, end);
      else if (this.mode === 'sequence') this.addResidues(chunk, i, end, hasCr);
      else if (!this.sawContentBeforeTitle && !isBlank(chunk, i, end)) this.sawContentBeforeTitle = true;
      if (newline < 0) return;
      this.endLine(true, this.base + newline + 1);
      i = newline + 1;
    }
  }

  /** Ends the stream: a last line with no line end still counts. */
  finish(): void {
    if (!this.lineStart) this.endLine(false, this.offset);
    this.lineStart = true;
  }

  /** `next` is the offset just after the line end. */
  private endLine(terminated: boolean, next: number): void {
    if (this.mode === 'title') {
      this.sink.title(decodeTitle(this.titleBytes, this.titleLength), next);
      this.mode = 'sequence';
    } else if (this.mode === 'sequence') {
      this.sink.lineEnd(this.lineResidues, this.lineBytes + (terminated ? 1 : 0), terminated);
    }
    this.lineStart = true;
  }

  private addTitle(chunk: Uint8Array, from: number, to: number): void {
    const room = MAX_TITLE_BYTES - this.titleLength;
    const take = Math.min(room, to - from);
    if (take <= 0) return;
    this.titleBytes.push(chunk.slice(from, from + take));
    this.titleLength += take;
  }

  private addResidues(chunk: Uint8Array, from: number, to: number, hasCr: boolean): void {
    this.lineBytes += to - from;
    if (!hasCr) {
      if (to > from) this.sink.residues(chunk, from, to, this.base + from);
      this.lineResidues += to - from;
      return;
    }
    let start = from;
    for (let k = from; k < to; k++) {
      if (chunk[k] !== CR) continue;
      if (k > start) this.sink.residues(chunk, start, k, this.base + start);
      this.lineResidues += k - start;
      start = k + 1;
    }
    if (to > start) this.sink.residues(chunk, start, to, this.base + start);
    this.lineResidues += to - start;
  }
}

function isBlank(chunk: Uint8Array, from: number, to: number): boolean {
  for (let k = from; k < to; k++) {
    const b = chunk[k] as number;
    if (b !== 32 && b !== 9 && b !== CR) return false;
  }
  return true;
}

const titleDecoder = new TextDecoder();

function decodeTitle(parts: readonly Uint8Array[], length: number): string {
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return titleDecoder.decode(bytes).replace(/\r$/, '');
}

/** Name (first word) and description (the rest) of a title line. */
export function splitTitle(text: string): { name: string; description: string } {
  const trimmed = text.trim();
  const space = trimmed.search(/\s/);
  return space < 0
    ? { name: trimmed, description: '' }
    : { name: trimmed.slice(0, space), description: trimmed.slice(space + 1).trim() };
}
