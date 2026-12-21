import { explainUnreadable, loadText, MAX_RECORDS_PER_INPUT } from './openSequence';

describe('loadText', () => {
  it('reads pasted FASTA through the format readers', () => {
    const result = loadText('>pTest demo plasmid\nacgtnnac\nGGCC\n');
    expect(result).toMatchObject({
      ok: true,
      notOpened: 0,
      records: [{ name: 'pTest', description: 'pTest demo plasmid', seq: 'ACGTNNACGGCC', alphabet: 'dna' }],
    });
  });

  it('reads raw sequence text with digits and whitespace', () => {
    expect(loadText('  1 acgt acgt\n 9 ggcc\n')).toMatchObject({
      ok: true,
      records: [{ seq: 'ACGTACGTGGCC', alphabet: 'dna', topology: 'linear' }],
    });
  });

  it('reads a circular GenBank record with its features', () => {
    const genbank = [
      'LOCUS       demo                      12 bp    DNA     circular SYN 01-JAN-2020',
      'DEFINITION  demo record.',
      'FEATURES             Location/Qualifiers',
      '     misc_feature    1..6',
      '                     /label="part"',
      'ORIGIN',
      '        1 acgtnnacgg cc',
      '//',
      '',
    ].join('\n');
    expect(loadText(genbank)).toMatchObject({
      ok: true,
      records: [{ name: 'demo', topology: 'circular', features: [{ name: 'part' }] }],
    });
  });

  it('opens every record of a multi-record file', () => {
    const fasta = ['>a', 'ACGT', '>b', 'TTGG', '>c', 'CCAA', ''].join('\n');
    const result = loadText(fasta);
    expect(result.ok && 'records' in result && result.records.map((record) => record.name)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('caps a very large multi-record file and reports the rest', () => {
    const count = MAX_RECORDS_PER_INPUT + 7;
    const fasta = Array.from({ length: count }, (_, i) => `>c${i}\nACGTACGT`).join('\n');
    const result = loadText(fasta);
    expect(result).toMatchObject({ ok: true, notOpened: 7 });
    expect(result.ok && 'records' in result && result.records).toHaveLength(MAX_RECORDS_PER_INPUT);
  });

  it('reports empty input, unreadable text and bare accessions', () => {
    expect(loadText('  \n')).toEqual({ ok: false, error: 'empty' });
    expect(loadText('L09137.2')).toEqual({ ok: false, error: 'accessionNeedsNetwork' });
    expect(loadText('NC_000913')).toEqual({ ok: false, error: 'accessionNeedsNetwork' });
    expect(loadText('hello, world! 42% of notes are not sequences.')).toEqual({
      ok: false,
      error: 'unknownFormat',
    });
  });

  it('names the stray characters in a paste that is otherwise bases', () => {
    expect(loadText('ATGC!!@@')).toEqual({ ok: false, error: 'strayCharacters', detail: '! @' });
    expect(loadText('ATG CAT\nGGC#TAA')).toEqual({ ok: false, error: 'strayCharacters', detail: '#' });
  });

  it('reads a bare peptide, because prose made only of residue letters is a valid paste', () => {
    expect(loadText('MKWVTFISLLFLFSSAYS')).toMatchObject({
      ok: true,
      records: [{ alphabet: 'protein', seq: 'MKWVTFISLLFLFSSAYS' }],
    });
  });

  describe('notes on what the reader changed', () => {
    const notesOf = (text: string) => {
      const result = loadText(text);
      return result.ok && 'notes' in result ? result.notes : null;
    };

    it('has none for a plain single record', () => {
      expect(notesOf('>a\nACGTACGT\n')).toEqual([]);
    });

    it('says how many records a paste held', () => {
      expect(notesOf('>a\nACGT\n>b\nTTGG\n')).toEqual([{ code: 'several_records', count: 2 }]);
    });

    it('says how many records were left out past the cap', () => {
      const fasta = Array.from({ length: MAX_RECORDS_PER_INPUT + 3 }, (_, i) => `>c${i}\nACGT`).join('\n');
      expect(notesOf(fasta)).toEqual([
        { code: 'several_records', count: MAX_RECORDS_PER_INPUT },
        { code: 'records_not_opened', count: 3 },
      ]);
    });

    it('skips a record with no sequence instead of opening an empty tab', () => {
      const result = loadText('>empty\n>full\nACGT\n');
      expect(result).toMatchObject({ ok: true, records: [{ name: 'full' }], notOpened: 0 });
      expect(notesOf('>empty\n>full\nACGT\n')).toEqual([{ code: 'record_skipped', count: 1 }]);
    });

    it('flags a sequence that mixes T and U, which was read as DNA', () => {
      expect(loadText('ATGGCUUAA')).toMatchObject({ ok: true, records: [{ alphabet: 'dna' }] });
      expect(notesOf('ATGGCUUAA')).toEqual([{ code: 'mixed_t_u', count: 1 }]);
      expect(notesOf('AUGGCCUUAA')).toEqual([]);
    });

    it('passes on the warnings of the format readers', () => {
      expect(notesOf('a note\n>a\nAC!GT\n')).toEqual([
        { code: 'characters_removed', count: 1 },
        { code: 'content_ignored', count: 1 },
      ]);
    });
  });
});

describe('explainUnreadable', () => {
  it('calls prose an unknown format, not a damaged sequence', () => {
    expect(
      explainUnreadable('The quick brown fox jumps over the lazy dog.\nShopping list: milk, eggs!'),
    ).toEqual({
      ok: false,
      error: 'unknownFormat',
    });
  });
});
