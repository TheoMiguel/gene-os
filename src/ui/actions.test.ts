import { describe, expect, it } from 'vitest';
import { loadNotesNotice } from './actions';

describe('loadNotesNotice', () => {
  it('is empty when no input had notes', () => {
    expect(loadNotesNotice([])).toBeNull();
  });

  it('names the file and lists each change as a warning', () => {
    const notice = loadNotesNotice([
      {
        name: 'reads.fasta',
        notes: [
          { code: 'several_records', count: 2 },
          { code: 'mixed_t_u', count: 1 },
        ],
      },
    ]);
    expect(notice).toMatchObject({
      key: 'load.notesFile',
      params: { name: 'reads.fasta' },
      tone: 'warn',
      details: [
        { key: 'load.note.severalRecords', params: { count: '2' } },
        { key: 'load.note.mixedTU', params: { count: '1' } },
      ],
    });
  });

  it('says a paste, or several inputs, without a file name', () => {
    const note = { code: 'record_skipped', count: 1 } as const;
    expect(loadNotesNotice([{ name: null, notes: [note] }])?.key).toBe('load.notesPaste');
    expect(
      loadNotesNotice([
        { name: 'a.gb', notes: [note] },
        { name: 'b.gb', notes: [note] },
      ])?.key,
    ).toBe('load.notesMany');
  });
});
