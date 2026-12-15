/**
 * Writes a synthetic genome FASTA shaped like a mammalian assembly, to test large-file mode on a real file:
 * 33 chromosomes of 20 to 190 Mb, 4,000 unplaced scaffolds of 1 to 100 kb, soft-masked (lower-case) repeats,
 * long N runs (gaps, telomeres), GC that varies along each chromosome, and 60 residues per line. The output is
 * the same for the same seed. It also writes a gzip copy and a manifest of planted primer and motif sites.
 *
 * Usage: node scripts/make-synthetic-genome.ts <out-dir> [--scale 0.01] [--no-gzip]
 * `--scale` shrinks every length, for a quick run. Node 22.6 or later runs TypeScript directly.
 */
import {
  closeSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  openSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

const args = process.argv.slice(2);
const outDir = args.find((arg) => !arg.startsWith('--'));
if (!outDir) {
  console.error('usage: node scripts/make-synthetic-genome.ts <out-dir> [--scale 0.01] [--no-gzip]');
  process.exit(1);
}
const scaleArg = args.indexOf('--scale');
const scale = scaleArg >= 0 ? Number(args[scaleArg + 1]) : 1;
const gzip = !args.includes('--no-gzip');

const LINE = 60;
const CHROMOSOMES = 33;
const SCAFFOLDS = 4000;
/** A primer pair planted once, so a whole-genome search must report one product. */
const FORWARD = 'CTGACCTAGTGCAGGTACGA';
const REVERSE = 'GTTCAGCATCGGACTAAGTC';
const MOTIF = 'GACTTAGTCCGATGCTGAAC';

/** xorshift32: fast and deterministic. */
let state = 0x9e3779b9;
const next = () => {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return state >>> 0;
};
const uniform = () => next() / 4294967296;
const between = (low: number, high: number) => Math.floor(low + uniform() * (high - low + 1));

/** For each GC level (35% to 55%), a byte -> base table that gives that GC fraction. */
const GC_LEVELS = 21;
const TABLES = Array.from({ length: GC_LEVELS }, (_, level) => {
  const gc = 0.35 + level * 0.01;
  const table = new Uint8Array(256);
  for (let b = 0; b < 256; b++) {
    const p = (b + 0.5) / 256;
    const base = p < (1 - gc) / 2 ? 'A' : p < 1 - gc ? 'T' : p < 1 - gc / 2 ? 'G' : 'C';
    table[b] = base.charCodeAt(0);
  }
  return table;
});

const residues = (n: number) => Math.max(1, Math.round(n * scale));

const chromosomeNames = [...Array.from({ length: 31 }, (_, i) => `chr${i + 1}`), 'chrX', 'chrY'];
const chromosomeLengths = chromosomeNames.map((_, i) =>
  residues(20_000_000 + 170_000_000 * (1 - i / (CHROMOSOMES - 1)) ** 2.4),
);

mkdirSync(outDir, { recursive: true });
const fastaPath = join(outDir, 'synthetic-genome.fa');
const fd = openSync(fastaPath, 'w');
const BUFFER = 16 * 1024 * 1024;
const out = Buffer.alloc(BUFFER + 4096);
let used = 0;
let written = 0;
const flush = () => {
  writeSync(fd, out, 0, used);
  written += used;
  used = 0;
};
const writeText = (text: string) => {
  if (used + text.length > BUFFER) flush();
  used += out.write(text, used, 'latin1');
};

interface Plant {
  readonly at: number;
  readonly text: string;
}
const manifest: Record<string, unknown>[] = [];

/** Writes one sequence: GC segments, repeats in lower case, N runs, and the planted texts at their positions. */
function writeSequence(name: string, description: string, length: number, plants: readonly Plant[]) {
  writeText(`>${name} ${description}\n`);
  const telomere = Math.min(10_000, Math.floor(length / 20));
  let column = 0;
  let level = between(0, GC_LEVELS - 1);
  let segmentLeft = 0;
  let maskLeft = 0;
  let masked = false;
  let gapLeft = telomere;
  let plant = 0;
  let plantOffset = -1;
  for (let i = 0; i < length; i++) {
    let byte: number;
    const current = plants[plant];
    if (current && i === current.at) plantOffset = 0;
    if (plantOffset >= 0 && current) {
      byte = current.text.charCodeAt(plantOffset++);
      if (plantOffset === current.text.length) {
        plantOffset = -1;
        plant++;
      }
    } else if (gapLeft > 0 || i >= length - telomere) {
      byte = 78;
      gapLeft--;
    } else {
      if (segmentLeft-- <= 0) {
        level = Math.min(GC_LEVELS - 1, Math.max(0, level + between(-3, 3)));
        segmentLeft = between(100_000, 1_000_000);
      }
      if (maskLeft-- <= 0) {
        masked = !masked && uniform() < 0.5;
        maskLeft = masked ? between(100, 6000) : between(200, 8000);
        // A sequencing gap now and then: a run of N of 100 bp to 50 kb.
        if (uniform() < 0.002) gapLeft = between(100, 50_000);
      }
      byte = (TABLES[level] as Uint8Array)[next() & 0xff] as number;
      if (masked) byte |= 0x20;
    }
    out[used++] = byte;
    if (++column === LINE) {
      out[used++] = 10;
      column = 0;
      if (used >= BUFFER) flush();
    }
  }
  if (column > 0) out[used++] = 10;
}

const complement: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' };
const reverseComplement = (s: string) =>
  [...s]
    .reverse()
    .map((c) => complement[c])
    .join('');
const amplicon = `${FORWARD}${'ACGT'.repeat(90)}${reverseComplement(REVERSE)}`;

const started = performance.now();
chromosomeNames.forEach((name, i) => {
  const length = chromosomeLengths[i] as number;
  const plants: Plant[] = [];
  if (i === 1) {
    const at = Math.floor(length / 2);
    plants.push({ at, text: amplicon });
    manifest.push({
      kind: 'amplicon',
      sequence: name,
      start: at + 1,
      end: at + amplicon.length,
      length: amplicon.length,
    });
  }
  if (i === 0) {
    const at = length - Math.min(200_000, Math.floor(length / 10));
    plants.push({ at, text: MOTIF });
    manifest.push({ kind: 'motif', sequence: name, start: at + 1, end: at + MOTIF.length, motif: MOTIF });
  }
  writeSequence(name, `synthetic chromosome ${i + 1}`, length, plants);
  console.log(`${name} ${length.toLocaleString()} bp, ${((written + used) / 1e9).toFixed(2)} GB`);
});
for (let k = 0; k < SCAFFOLDS; k++) {
  const name = `chrUn_scaffold_${String(k + 1).padStart(4, '0')}`;
  const length = residues(between(1000, 100_000));
  const plants: Plant[] = [];
  if (k === 2500 && length > MOTIF.length + 10) {
    const at = Math.floor(length / 3);
    plants.push({ at, text: MOTIF });
    manifest.push({ kind: 'motif', sequence: name, start: at + 1, end: at + MOTIF.length, motif: MOTIF });
  }
  writeSequence(name, 'unplaced scaffold', length, plants);
}
flush();
closeSync(fd);
console.log(
  `wrote ${fastaPath}: ${(written / 1e9).toFixed(2)} GB in ${((performance.now() - started) / 1000).toFixed(0)} s`,
);

writeFileSync(
  join(outDir, 'synthetic-genome.json'),
  `${JSON.stringify({ forward: FORWARD, reverse: REVERSE, motif: MOTIF, planted: manifest }, null, 2)}\n`,
);

if (gzip) {
  const gzipStarted = performance.now();
  await pipeline(createReadStream(fastaPath), createGzip({ level: 1 }), createWriteStream(`${fastaPath}.gz`));
  console.log(`wrote ${fastaPath}.gz in ${((performance.now() - gzipStarted) / 1000).toFixed(0)} s`);
}
