import { gzipSync } from 'node:zlib';
import { startGenomeJob } from './client';
import { READ_CHUNK_BYTES } from './source';
import { bytesOf, randomGenomeText, referenceParse } from './test-support';
import type { GenomeIndex, GenomeSequence } from './types';

const text = randomGenomeText(31, [3 * READ_CHUNK_BYTES + 77, 500, 20_000]);
const plain = new File([bytesOf(text)], 'genome.fa');
const packed = new File([gzipSync(bytesOf(text))], 'genome.fa.gz');
const reference = referenceParse(text);

async function index(file: File): Promise<GenomeIndex> {
  const outcome = await startGenomeJob({ type: 'index', file }, () => {}).outcome;
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value;
}

describe('genome jobs', () => {
  it('index a plain and a gzip file to the same sequences, reporting progress', async () => {
    const seen: number[] = [];
    const outcome = await startGenomeJob({ type: 'index', file: plain }, (p) => seen.push(p.done)).outcome;
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.value.sequences.map((s) => s.length)).toEqual(reference.map((r) => r.residues.length));
    expect(seen.at(-1)).toBe(plain.size);
    const fromGzip = await index(packed);
    expect(fromGzip.compression).toBe('gzip');
    expect(fromGzip.sequences).toEqual(outcome.value.sequences);
  });

  it('read a region by slice from a plain file and by inflating a gzip file', async () => {
    const entry = (await index(plain)).sequences[0] as GenomeSequence;
    const start = 2 * READ_CHUNK_BYTES - 100;
    const end = start + 5000;
    for (const [file, compression] of [
      [plain, 'none'],
      [packed, 'gzip'],
    ] as const) {
      const outcome = await startGenomeJob({ type: 'region', file, compression, entry, start, end }, () => {})
        .outcome;
      if (!outcome.ok) throw new Error(outcome.error);
      expect(new TextDecoder().decode(outcome.value)).toBe(
        reference[0]?.residues.slice(start, end).toUpperCase(),
      );
    }
  });

  it('report a file that is not FASTA, and a cancel', async () => {
    const notFasta = await startGenomeJob({ type: 'index', file: new File(['LOCUS x\n'], 'x.gb') }, () => {})
      .outcome;
    expect(notFasta).toEqual({ ok: false, error: 'notFasta' });
    const job = startGenomeJob({ type: 'index', file: plain }, () => {});
    job.cancel();
    expect(await job.outcome).toEqual({ ok: false, error: 'cancelled' });
  });
});
