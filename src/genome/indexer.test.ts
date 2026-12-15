import { indexChunks } from './indexer';
import {
  checkRegion,
  parsePosition,
  RegionReader,
  regionByteRange,
  regionName,
  regionRecord,
  residueOffset,
} from './region';
import {
  bytesOf,
  cutEvery,
  cutRandomly,
  randomGenomeText,
  randomResidues,
  randomSource,
  referenceParse,
  wrapResidues,
} from './test-support';
import { GC_BIN_EMPTY, GC_BIN_SCALE, type GenomeIndex, type GenomeSequence } from './types';

const count = (text: string, letters: RegExp) => text.match(letters)?.length ?? 0;

function expectMatchesReference(index: GenomeIndex | null, text: string) {
  expect(index).not.toBeNull();
  const reference = referenceParse(text);
  expect(index?.sequences.map((s) => s.name)).toEqual(reference.map((r) => r.name));
  index?.sequences.forEach((entry, i) => {
    const ref = reference[i] as (typeof reference)[number];
    expect(entry.description).toBe(ref.description);
    expect(entry.length).toBe(ref.residues.length);
    expect(entry.gc).toBe(count(ref.residues, /[GCgc]/g));
    expect(entry.n).toBe(count(ref.residues, /[Nn]/g));
    expect(entry.softMasked).toBe(count(ref.residues, /[a-z]/g));
  });
  expect(index?.uncompressedBytes).toBe(bytesOf(text).length);
}

/** Reads a region with the reader, feeding the stream in pieces, and returns it as text. */
function readRegion(bytes: Uint8Array, entry: GenomeSequence, start: number, end: number, piece: number) {
  const reader = new RegionReader(entry, start, end);
  for (let at = 0; at < bytes.length && !reader.done; at += piece)
    reader.push(bytes.subarray(at, at + piece), at);
  return new TextDecoder().decode(reader.result());
}

describe('streaming FASTA indexer', () => {
  const text = randomGenomeText(7, [1000, 61, 60, 0, 5000, 1]);
  const bytes = bytesOf(text);

  it.each([1, 2, 3, 7, 59, 60, 61, 4096])('gives the same index for %i-byte chunks', (size) => {
    expectMatchesReference(indexChunks(cutEvery(bytes, [size])), text);
  });

  it('gives the same index for random chunk boundaries', () => {
    const random = randomSource(3);
    for (let round = 0; round < 20; round++)
      expectMatchesReference(indexChunks(cutRandomly(bytes, random, 97)), text);
  });

  it('records the .fai line layout and the offset of the first residue', () => {
    const index = indexChunks([bytes]) as GenomeIndex;
    const first = index.sequences[0] as GenomeSequence;
    expect(first.offset).toBe(text.indexOf('\n') + 1);
    expect(first.lineBases).toBe(60);
    expect(first.lineBytes).toBe(61);
    expect(index.sequences.every((s) => s.regular)).toBe(true);
    const empty = index.sequences[3] as GenomeSequence;
    expect(empty.length).toBe(0);
    expect(index.totals.sequences).toBe(6);
    expect(index.totals.length).toBe(1000 + 61 + 60 + 5000 + 1);
  });

  it('cuts titles split across chunks and keeps the description', () => {
    const fasta = '>chrUn_scaffold_1 horse unplaced\r\nACGT\r\n>x\nAC\n';
    const index = indexChunks(cutEvery(bytesOf(fasta), [3])) as GenomeIndex;
    expect(index.sequences.map((s) => [s.name, s.description, s.length])).toEqual([
      ['chrUn_scaffold_1', 'horse unplaced', 4],
      ['x', '', 2],
    ]);
  });

  it('treats CR LF as a line end, also when a chunk ends between CR and LF', () => {
    const fasta = `>a\r\n${wrapResidues(randomResidues(randomSource(1), 250), 50, '\r\n')}`;
    for (const size of [1, 2, 51, 52, 53]) {
      const index = indexChunks(cutEvery(bytesOf(fasta), [size])) as GenomeIndex;
      const entry = index.sequences[0] as GenomeSequence;
      expect(entry.length).toBe(250);
      expect(entry.lineBases).toBe(50);
      expect(entry.lineBytes).toBe(52);
      expect(entry.regular).toBe(true);
    }
  });

  it('counts lower case as soft-masked and N runs, whatever the case', () => {
    const index = indexChunks([bytesOf('>m\nACgtnnNN\nacGT\n')]) as GenomeIndex;
    expect(index.sequences[0]).toMatchObject({ length: 12, gc: 4, n: 4, softMasked: 6 });
  });

  it('marks irregular line lengths', () => {
    const cases: [string, boolean][] = [
      ['>a\nACGT\nACGT\nAC\n', true],
      ['>a\nACGT\nACGT\nAC', true],
      ['>a\nACGT\nACGT\n\n\n', true],
      ['>a\n\nACGT\nAC\n', true],
      ['>a\nACGT\nAC\nACGT\n', false],
      ['>a\nACGT\nACGTA\n', false],
      ['>a\nACGT\n\nACGT\n', false],
      ['>a\nACGT\r\nACGT\nAC\n', false],
    ];
    for (const [fasta, regular] of cases)
      expect((indexChunks([bytesOf(fasta)]) as GenomeIndex).sequences[0]?.regular, fasta).toBe(regular);
  });

  it('refuses text that is not FASTA', () => {
    expect(indexChunks([bytesOf('LOCUS x\nORIGIN\n')])).toBeNull();
    expect(indexChunks([bytesOf('')])).toBeNull();
    expect(indexChunks([bytesOf('\n\n>a\nAC\n')])).not.toBeNull();
  });

  it('bins GC along the sequence, with an empty mark for a bin of only N', () => {
    const residues = `${'G'.repeat(1000)}${'N'.repeat(1000)}${'A'.repeat(1000)}${'GC'.repeat(500)}`;
    const index = indexChunks(cutEvery(bytesOf(`>g\n${wrapResidues(residues, 60)}`), [777])) as GenomeIndex;
    const bins = [...(index.sequences[0] as GenomeSequence).gcBins];
    expect(bins).toHaveLength(128);
    expect(bins[0]).toBe(GC_BIN_SCALE);
    expect(bins[40]).toBe(GC_BIN_EMPTY);
    expect(bins[80]).toBe(0);
    expect(bins[127]).toBe(GC_BIN_SCALE);
    const short = indexChunks([bytesOf('>s\nGGAA\n')]) as GenomeIndex;
    expect([...(short.sequences[0] as GenomeSequence).gcBins]).toEqual([250, 250, 0, 0]);
  });
});

describe('region reads', () => {
  const text = randomGenomeText(11, [10_000, 3, 777, 4321], 60);
  const bytes = bytesOf(text);
  const reference = referenceParse(text);
  const index = indexChunks([bytes]) as GenomeIndex;

  it('maps a position to its byte by the .fai arithmetic', () => {
    const entry = index.sequences[0] as GenomeSequence;
    expect(residueOffset(entry, 0)).toBe(entry.offset);
    expect(residueOffset(entry, 60)).toBe(entry.offset + 61);
    expect(String.fromCharCode(bytes[residueOffset(entry, 1234)] as number)).toBe(
      reference[0]?.residues[1234],
    );
  });

  it('reads the same residues as a full parse, on many random regions', () => {
    const random = randomSource(5);
    for (let round = 0; round < 300; round++) {
      const which = Math.floor(random() * index.sequences.length);
      const entry = index.sequences[which] as GenomeSequence;
      const start = Math.floor(random() * entry.length);
      const end = start + 1 + Math.floor(random() * (entry.length - start));
      const range = regionByteRange(entry, start, end);
      const slice = bytes.subarray(range.from, range.to);
      const expected = (reference[which]?.residues ?? '').slice(start, end).toUpperCase();
      expect(readRegion(slice, { ...entry, offset: entry.offset - range.from }, start, end, 1 << 20)).toBe(
        expected,
      );
      expect(readRegion(bytes, entry, start, end, 1 + Math.floor(random() * 300))).toBe(expected);
    }
  });

  it('reads an irregular sequence by counting residues', () => {
    const fasta = '>i\nACGTA\nCG\nTTTTTTT\nGa\n>j\nCC\n';
    const irregular = indexChunks([bytesOf(fasta)]) as GenomeIndex;
    const entry = irregular.sequences[0] as GenomeSequence;
    expect(entry.regular).toBe(false);
    expect(readRegion(bytesOf(fasta), entry, 4, 15, 3)).toBe('ACGTTTTTTTG');
    expect(readRegion(bytesOf(fasta), entry, 15, 16, 1)).toBe('A');
  });

  it('names a region 1-based with grouped digits and builds a linear DNA record', () => {
    const entry = { ...(index.sequences[0] as GenomeSequence), name: 'chr1' };
    const region = { sequence: 0, start: 1_000_000, end: 2_000_000 };
    expect(regionName(entry, region)).toBe('chr1:1,000,001-2,000,000');
    const record = regionRecord(entry, { sequence: 0, start: 0, end: 4 }, bytesOf('ACGT'));
    expect(record).toMatchObject({ name: 'chr1:1-4', seq: 'ACGT', alphabet: 'dna', topology: 'linear' });
  });
});

describe('typed regions', () => {
  const index = indexChunks([bytesOf('>chr1\nACGTACGTAC\n>chr2\nAC\n')]) as GenomeIndex;
  const names = new Map(index.sequences.map((s, i) => [s.name, i]));
  const check = (name: string, start: string, end: string, max = 100) =>
    checkRegion(index.sequences, names, name, start, end, max);

  it('turns 1-based inclusive positions into a half-open region', () => {
    expect(check('chr1', '1', '10')).toEqual({ ok: true, region: { sequence: 0, start: 0, end: 10 } });
    expect(check(' chr2 ', '2', '2')).toEqual({ ok: true, region: { sequence: 1, start: 1, end: 2 } });
    expect(parsePosition('1,000,001')).toBe(1_000_001);
    expect(parsePosition('1 000')).toBe(1000);
    expect(parsePosition('1.5')).toBeNull();
  });

  it('says why a region cannot open', () => {
    expect(check('chrX', '1', '2')).toEqual({ ok: false, error: 'unknown' });
    expect(check('chr1', '0', '2')).toEqual({ ok: false, error: 'invalid' });
    expect(check('chr1', '5', '11')).toEqual({ ok: false, error: 'invalid' });
    expect(check('chr1', '6', '5')).toEqual({ ok: false, error: 'invalid' });
    expect(check('chr1', '1', '10', 9)).toEqual({ ok: false, error: 'tooLong' });
  });
});
