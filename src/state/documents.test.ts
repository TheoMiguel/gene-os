import { describe, expect, it } from 'vitest';
import { readSequenceText } from '../formats';
import { createDocumentStore, type SeqDocument, shownTab, tabAvailable } from './documents';

const recordOf = (text: string) => {
  const read = readSequenceText(text);
  if (!read.ok) throw new Error('fixture did not read');
  return read.records[0] as NonNullable<(typeof read.records)[0]>;
};

const dna = recordOf('>dna\nATGGTGAGCAAGGGCGAGGAG\n');
const protein = recordOf('>prot\nMSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKF\n');

describe('tools that need nucleotides', () => {
  it('are off for a protein and on for DNA', () => {
    for (const tab of ['primers', 'digest', 'codons', 'cloning'] as const) {
      expect(tabAvailable(protein, tab)).toBe(false);
      expect(tabAvailable(dna, tab)).toBe(true);
    }
    expect(tabAvailable(protein, 'summary')).toBe(true);
    expect(tabAvailable(protein, 'alignment')).toBe(true);
  });

  it('cannot be chosen on a protein document', () => {
    const store = createDocumentStore();
    store.open(protein);
    const id = store.activeId.value as string;
    store.setActiveTab(id, 'digest');
    expect((store.activeSequence.value as SeqDocument).activeTab).toBe('summary');
    store.setActiveTab(id, 'alignment');
    expect((store.activeSequence.value as SeqDocument).activeTab).toBe('alignment');
  });

  it('fall back to the summary when a protein document was left on one', () => {
    const doc: SeqDocument = { kind: 'sequence', id: 'd1', record: protein, activeTab: 'cloning' };
    expect(shownTab(doc)).toBe('summary');
    expect(shownTab({ ...doc, record: dna })).toBe('cloning');
  });
});
