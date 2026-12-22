import { describe, expect, it } from 'vitest';
import { workspace } from '../state/documents';
import { loadInputs, loadNotesNotice, loadReport, notice, openExportPanel } from './actions';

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

describe('loadInputs', () => {
  it('reports the changes on the document that opened, not in the status bar', async () => {
    expect(await loadInputs([{ kind: 'text', text: '>a\nACGT\n>b\nTTGG\n' }])).toBe(true);
    expect(notice.value).toBeNull();
    expect(loadReport.value).toMatchObject({
      docId: workspace.activeId.value,
      notice: { key: 'load.notesPaste', details: [{ key: 'load.note.severalRecords' }] },
    });
  });

  it('clears the report when the next load has nothing to say', async () => {
    await loadInputs([{ kind: 'text', text: '>c\nACGTACGT\n' }]);
    expect(loadReport.value).toBeNull();
  });
});

describe('openExportPanel', () => {
  it('opens the Export page of the active document', async () => {
    await loadInputs([{ kind: 'text', text: 'ACGTACGTACGTACGTACGT' }]);
    openExportPanel();
    const doc = workspace.activeDocument.value;
    expect(doc?.kind === 'sequence' && doc.activeTab).toBe('export');
  });

  it('does nothing with no document open', () => {
    workspace.showNewSequence();
    expect(() => openExportPanel()).not.toThrow();
    expect(workspace.activeId.value).toBeNull();
  });
});
