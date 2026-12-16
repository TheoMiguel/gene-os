import { ENZYME_CATALOG, scanSites } from '../../engine/restriction';
import type { SeqRecord } from '../../engine/types';
import { excisionPair, MAX_SUGGESTIONS, sizeLabel, suggestions } from './suggest';

const enzymes = (...names: string[]) =>
  names.map((name) => {
    const found = ENZYME_CATALOG.find((enzyme) => enzyme.name === name);
    if (!found) throw new Error(`no enzyme ${name}`);
    return found;
  });

/** A record whose only EcoRI and HindIII sites flank the middle third, which has neither. */
function fixture(): SeqRecord {
  const filler = (n: number) => 'ACGTTGCA'.repeat(Math.ceil(n / 8)).slice(0, n);
  const seq = `${filler(200)}GAATTC${filler(600)}AAGCTT${filler(200)}`;
  return {
    id: 'fix',
    name: 'fixture',
    description: '',
    alphabet: 'dna',
    topology: 'linear',
    seq,
    features: [],
    metadata: {},
  };
}

const ids = (list: readonly { id: string }[]) => list.map((one) => one.id);

describe('workspace proposals', () => {
  const record = fixture();
  const scan = scanSites(record.seq, 'linear', enzymes('EcoRI', 'HindIII'));
  /** The middle third: inside the two cut sites and long enough for a PCR. */
  const middle = { start: 300, end: 700, strand: 1 as const };

  it('proposes a PCR, a digest and an annotation for a selected region', () => {
    const list = suggestions({ record, selection: middle, scan });
    expect(ids(list)).toContain('designPcr');
    expect(ids(list)).toContain('excise');
    expect(ids(list)).toContain('annotate');
    expect(list.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
  });

  it('names the two enzymes that release the selection and the fragment they leave', () => {
    const pair = excisionPair(scan, middle);
    expect(pair?.upstream).toBe('EcoRI');
    expect(pair?.downstream).toBe('HindIII');
    // EcoRI cuts after G at 200, HindIII after A at 806.
    expect(pair?.cuts).toEqual([201, 807]);
    expect(pair?.fragment).toBe(606);
  });

  it('offers no excision when an enzyme cuts inside the selection', () => {
    const across = { start: 100, end: 400, strand: 1 as const };
    expect(excisionPair(scan, across)).toBeNull();
    const list = suggestions({ record, selection: across, scan });
    expect(ids(list)).not.toContain('excise');
  });

  it('looks across the origin of a plasmid for the cut before the selection', () => {
    // Circular, so the EcoRI site at 200 sits before a selection that starts at 900, going round the origin.
    const plasmid: SeqRecord = { ...record, topology: 'circular' };
    const circular = scanSites(plasmid.seq, 'circular', enzymes('EcoRI', 'HindIII'));
    const pair = excisionPair(circular, { start: 900, end: 950 });
    expect(pair?.upstream).toBe('HindIII');
    expect(pair?.downstream).toBe('EcoRI');
    // HindIII cuts at 807, 93 bases before the start; EcoRI at 201, 263 bases past the end of the 1,012 bp
    // circle. The fragment is the selection plus both flanks.
    expect(pair?.fragment).toBe(50 + 93 + 263);
  });

  it('treats a short selection as an oligo and offers to find it elsewhere', () => {
    const short = { start: 300, end: 320, strand: 1 as const };
    const list = suggestions({ record, selection: short, scan });
    expect(ids(list)).toContain('oligo');
    expect(ids(list)).toContain('findMotif');
    expect(ids(list)).not.toContain('designPcr');
  });

  it('falls back to the whole record when nothing is selected', () => {
    const list = suggestions({ record, selection: null, scan });
    expect(ids(list)).toEqual(['digestUnique', 'orfs']);
  });

  it('proposes nothing biological for a protein record', () => {
    const protein: SeqRecord = { ...record, alphabet: 'protein', seq: 'MKVLAAGIVGLLLAQPSMA' };
    expect(ids(suggestions({ record: protein, selection: { start: 0, end: 10, strand: 1 }, scan }))).toEqual([
      'annotate',
    ]);
    expect(suggestions({ record: protein, selection: null, scan })).toEqual([]);
  });

  it('writes a length the way a sentence would', () => {
    expect(sizeLabel(600)).toBe('600 bp');
    expect(sizeLabel(2_686)).toBe('2.7 kb');
    expect(sizeLabel(48_502)).toBe('49 kb');
  });
});
