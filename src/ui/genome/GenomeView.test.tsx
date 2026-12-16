// @vitest-environment jsdom

import { gzipSync } from 'node:zlib';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { bytesOf, randomGenomeText, referenceParse } from '../../genome/test-support';
import { LARGE_FILE_BYTES } from '../../genome/types';
import { createSessionController } from '../../project/session';
import { memoryBackend } from '../../project/session-store';
import { type GenomeDocument, workspace } from '../../state/documents';
import { connectFile, runtimeOf } from '../../state/genomes';
import { updateSettings } from '../../state/settings';
import { App } from '../App';
import { notice } from '../actions';

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
beforeEach(() => updateSettings({ language: 'en' }));
afterEach(() => {
  cleanup();
  workspace.documents.value = [];
  workspace.activeId.value = null;
  notice.value = null;
});

const text = randomGenomeText(41, [30_000, 1200, 800]);
const reference = referenceParse(text);

/** A File that reports a size above the large-file limit, so the size gate sends it to large-file mode. */
function largeFile(content: BlobPart, name: string): File {
  const file = new File([content], name);
  Object.defineProperty(file, 'size', { value: LARGE_FILE_BYTES + 1 });
  return file;
}

function drop(files: File[]) {
  fireEvent.drop(window, { dataTransfer: { types: ['Files'], files, items: [] } });
}

/** The open documents, read from the side menu, which is where the tabs live. */
function openDocuments(): string[] {
  const opener = screen.getByRole('button', { name: 'Open the menu' });
  fireEvent.click(opener);
  const names = [...document.querySelectorAll('.menu-doc-name')].map((doc) => doc.textContent ?? '');
  fireEvent.click(screen.getByRole('button', { name: 'Close the menu' }));
  return names;
}

async function openGenome(file: File) {
  render(<App />);
  drop([file]);
  await screen.findByRole('heading', { name: file.name, level: 1 });
  await screen.findByRole('grid', { name: 'Sequences in the file' });
}

describe('size gate', () => {
  it('refuses a FASTQ file of any size with a clear message', async () => {
    render(<App />);
    drop([new File(['@r1\nACGT\n+\nIIII\n'], 'reads.txt')]);
    expect(await screen.findByText(/FASTQ file of raw sequencer reads/)).toBeTruthy();
    drop([largeFile('ACGT', 'run.fastq.gz')]);
    await waitFor(() => expect(notice.value?.key).toBe('error.rawReads'));
    expect(openDocuments()).toHaveLength(0);
  });

  it('asks to convert a large file that is not FASTA', async () => {
    render(<App />);
    drop([largeFile('LOCUS       X 4 bp DNA\nORIGIN\n        1 acgt\n//\n', 'big.gb')]);
    expect(await screen.findByText(/larger than 100 MB.*Convert it to FASTA/)).toBeTruthy();
    expect(openDocuments()).toHaveLength(0);
  });

  it('opens a small gzip FASTA whole, like a plain one', async () => {
    render(<App />);
    drop([new File([gzipSync(bytesOf('>small\nACGTACGT\n'))], 'small.fa.gz')]);
    expect(await screen.findByRole('heading', { name: 'small', level: 1 })).toBeTruthy();
  });
});

describe('genome tab', () => {
  it('indexes a large FASTA and shows totals, the sequence table and the GC overview', async () => {
    await openGenome(largeFile(text, 'horse.fa'));
    expect(openDocuments()).toEqual(['horse.fa']);
    expect(screen.getByText('32,000 bp')).toBeTruthy();
    const grid = screen.getByRole('grid', { name: 'Sequences in the file' });
    expect(within(grid).getByText('seq1')).toBeTruthy();
    expect(within(grid).getByText('30,000')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^seq2: 1,200 bp, GC/ })).toBeTruthy();
  });

  it('opens a region as a sequence tab named by its coordinates', async () => {
    await openGenome(largeFile(text, 'horse.fa'));
    fireEvent.click(screen.getByRole('button', { name: /^seq2: 1,200 bp/ }));
    fireEvent.input(screen.getByRole('textbox', { name: 'Start' }), { target: { value: '101' } });
    fireEvent.input(screen.getByRole('textbox', { name: 'End' }), { target: { value: '1,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open region' }));
    expect(await screen.findByRole('heading', { name: 'seq2:101-1,000', level: 1 })).toBeTruthy();
    const record = workspace.sequences.value[0]?.record;
    expect(record?.seq).toBe(reference[1]?.residues.slice(100, 1000).toUpperCase());
  });

  it('explains a region that cannot open', async () => {
    await openGenome(largeFile(text, 'horse.fa'));
    fireEvent.input(screen.getByRole('textbox', { name: 'End' }), { target: { value: '30,001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open region' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/end at most 30,000/);
  });

  it('searches the whole genome for a motif and for a primer pair', async () => {
    const primerText = `>chrA\n${'T'.repeat(500)}GATTACAGGCTCATGCC${'A'.repeat(300)}GGATGGACCTTGGCAA${'T'.repeat(500)}\n`;
    await openGenome(largeFile(primerText, 'pcr.fa'));
    fireEvent.input(screen.getByRole('textbox', { name: 'Motif (IUPAC, both strands)' }), {
      target: { value: 'GATTACA' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/^1 matches on both strands/)).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Primer pair' }));
    fireEvent.input(screen.getByRole('textbox', { name: "Forward primer (5'→3')" }), {
      target: { value: 'GATTACAGGCTCATG' },
    });
    fireEvent.input(screen.getByRole('textbox', { name: "Reverse primer (5'→3')" }), {
      target: { value: 'TTGCCAAGGTCCATCC' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/The pair is specific/)).toBeTruthy();
    const products = screen.getByRole('grid', { name: 'Products' });
    expect(within(products).getByText('333')).toBeTruthy();
  });
});

describe('genome session restore', () => {
  it('keeps the index, not the file, and accepts only the same file again', async () => {
    const backend = memoryBackend();
    const session = createSessionController({ backend, debounceMs: 0 });
    const stop = session.start();
    await openGenome(largeFile(text, 'horse.fa'));
    await session.flush();
    await waitFor(() => expect([...backend.data.keys()].some((key) => key.startsWith('genome:'))).toBe(true));
    stop();
    cleanup();
    workspace.documents.value = [];

    const restored = createSessionController({ backend });
    expect(await restored.restore()).toMatchObject({ status: 'restored', documents: 1 });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'File not connected' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open region' })).toHaveProperty('disabled', true);
    const doc = workspace.documents.value[0] as GenomeDocument;
    expect(doc.index?.sequences).toHaveLength(3);
    expect(runtimeOf(doc.id).file.value).toBeNull();

    expect(connectFile(doc, new File(['>x\nA\n'], 'horse.fa'))).toBe('mismatch');
    // Dropping the same file again connects the restored tab instead of indexing it a second time.
    drop([largeFile(text, 'horse.fa')]);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'File not connected' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Open region' })).toHaveProperty('disabled', false);
    expect(openDocuments()).toHaveLength(1);
  });
});
