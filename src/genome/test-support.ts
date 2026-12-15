/** Helpers for genome tests: deterministic random FASTA texts and ways to cut them into chunks. */

const encoder = new TextEncoder();
export const bytesOf = (text: string) => encoder.encode(text);

/** A small deterministic generator (mulberry32). */
export function randomSource(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random residues with soft-masked stretches and N runs. */
export function randomResidues(random: () => number, length: number): string {
  const out: string[] = [];
  let lower = false;
  for (let i = 0; i < length; ) {
    if (random() < 0.01) {
      const run = 1 + Math.floor(random() * 40);
      out.push('N'.repeat(Math.min(run, length - i)));
      i += run;
      continue;
    }
    if (random() < 0.02) lower = !lower;
    const base = 'ACGT'[Math.floor(random() * 4)] as string;
    out.push(lower ? base.toLowerCase() : base);
    i++;
  }
  return out.join('').slice(0, length);
}

/** Lines of `width` residues joined with `eol`, ending with `eol`. */
export function wrapResidues(residues: string, width: number, eol = '\n'): string {
  let text = '';
  for (let i = 0; i < residues.length; i += width) text += residues.slice(i, i + width) + eol;
  return text;
}

/** Cuts bytes into pieces of the given sizes, repeating the list. */
export function cutEvery(bytes: Uint8Array, sizes: readonly number[]): Uint8Array[] {
  const out: Uint8Array[] = [];
  let k = 0;
  for (let at = 0; at < bytes.length; k++) {
    const size = sizes[k % sizes.length] as number;
    out.push(bytes.slice(at, at + size));
    at += size;
  }
  return out;
}

/** Cuts bytes at random places. */
export function cutRandomly(bytes: Uint8Array, random: () => number, maxPiece: number): Uint8Array[] {
  const sizes: number[] = [];
  for (let total = 0; total < bytes.length; ) {
    const size = 1 + Math.floor(random() * maxPiece);
    sizes.push(size);
    total += size;
  }
  return cutEvery(bytes, sizes);
}

export async function* asAsync(chunks: Iterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  for (const chunk of chunks) yield chunk;
}

export async function collect(chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const chunk of chunks) parts.push(chunk.slice());
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export interface ReferenceSequence {
  readonly name: string;
  readonly description: string;
  readonly residues: string;
}

/** A whole-text FASTA parse to compare against: residues are every character except line ends. */
export function referenceParse(text: string): ReferenceSequence[] {
  const out: { name: string; description: string; parts: string[] }[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('>')) {
      const title = line.slice(1).replace(/\r$/, '').trim();
      const space = title.search(/\s/);
      out.push({
        name: space < 0 ? title : title.slice(0, space),
        description: space < 0 ? '' : title.slice(space + 1).trim(),
        parts: [],
      });
    } else out.at(-1)?.parts.push(line.replaceAll('\r', ''));
  }
  return out.map(({ name, description, parts }) => ({ name, description, residues: parts.join('') }));
}

/** A FASTA text of several random sequences, regular 60-residue lines. */
export function randomGenomeText(seed: number, lengths: readonly number[], width = 60, eol = '\n'): string {
  const random = randomSource(seed);
  return lengths
    .map(
      (length, i) =>
        `>seq${i + 1} sample ${i + 1}${eol}${wrapResidues(randomResidues(random, length), width, eol)}`,
    )
    .join('');
}
