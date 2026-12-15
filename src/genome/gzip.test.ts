import { crc32, deflateRawSync, gzipSync } from 'node:zlib';
import { ByteSource, bgzfBlockSize, inflate } from './gzip';
import { indexChunks } from './indexer';
import { contentKind, headOf, textChunks } from './source';
import { asAsync, bytesOf, collect, cutEvery, randomGenomeText } from './test-support';
import { GenomeError } from './types';

/** One BGZF block, as bgzip writes it: a gzip member whose extra field states its size. */
function bgzfBlock(data: Uint8Array): Uint8Array {
  const body = deflateRawSync(data);
  const block = new Uint8Array(18 + body.length + 8);
  block.set([0x1f, 0x8b, 8, 4, 0, 0, 0, 0, 0, 0xff, 6, 0, 66, 67, 2, 0]);
  const size = block.length - 1;
  block[16] = size & 0xff;
  block[17] = size >> 8;
  block.set(body, 18);
  const view = new DataView(block.buffer);
  view.setUint32(18 + body.length, crc32(data), true);
  view.setUint32(22 + body.length, data.length, true);
  return block;
}

function bgzf(data: Uint8Array, blockSize = 65_280): Uint8Array<ArrayBuffer> {
  const blocks: Uint8Array[] = [];
  for (let at = 0; at < data.length; at += blockSize)
    blocks.push(bgzfBlock(data.subarray(at, at + blockSize)));
  blocks.push(bgzfBlock(new Uint8Array()));
  return Buffer.concat(blocks);
}

const inflateAll = (bytes: Uint8Array, piece: number) =>
  collect(inflate(new ByteSource(asAsync(cutEvery(bytes, [piece])))));

const text = randomGenomeText(21, [200_000, 3000, 70_000]);
const plain = bytesOf(text);

describe('gzip inflation', () => {
  it('inflates a single member', async () => {
    expect(await inflateAll(gzipSync(plain), 4096)).toEqual(plain);
  });

  it('inflates concatenated members (cat a.gz b.gz)', async () => {
    const parts = [plain.subarray(0, 100_000), plain.subarray(100_000, 100_001), plain.subarray(100_001)];
    const joined = Buffer.concat(parts.map((part) => gzipSync(part)));
    for (const piece of [7, 1000, 1 << 20]) expect(await inflateAll(joined, piece)).toEqual(plain);
  });

  it('inflates BGZF blocks by their stated size', async () => {
    const blocked = bgzf(plain, 10_000);
    expect(bgzfBlockSize(blocked)).toBeGreaterThan(18);
    for (const piece of [5, 3333, 1 << 20]) expect(await inflateAll(blocked, piece)).toEqual(plain);
  });

  it('ignores zero padding after the last member and refuses other trailing bytes', async () => {
    const padded = Buffer.concat([gzipSync(plain), new Uint8Array(512)]);
    expect(await inflateAll(padded, 4096)).toEqual(plain);
    await expect(inflateAll(bytesOf('not gzip at all'), 4)).rejects.toBeInstanceOf(GenomeError);
  });

  it('indexes the inflated text exactly like the plain text', async () => {
    const fromGzip = indexChunks([await inflateAll(bgzf(plain, 4000), 9999)], 'gzip');
    const fromPlain = indexChunks([plain], 'gzip');
    expect(fromGzip).toEqual(fromPlain);
  });
});

describe('file sniffing', () => {
  it('reads the head of plain and gzip files', async () => {
    const file = new Blob([gzipSync(plain)]);
    expect(new TextDecoder().decode(await headOf(file, 'gzip', 10))).toBe(text.slice(0, 10));
    expect(new TextDecoder().decode(await headOf(new Blob([plain]), 'none', 10))).toBe(text.slice(0, 10));
    expect(await collect(textChunks(new Blob([bgzf(plain)]), 'gzip'))).toEqual(plain);
  });

  it('tells FASTA, FASTQ and other text apart', () => {
    expect(contentKind(bytesOf('\n>chr1\nACGT\n'))).toBe('fasta');
    expect(contentKind(bytesOf('@read1\nACGT\n+\nIIII\n'))).toBe('fastq');
    expect(contentKind(bytesOf('LOCUS       X\n'))).toBe('other');
    expect(contentKind(bytesOf('@not fastq\nhello\nworld\n'))).toBe('other');
  });
});
