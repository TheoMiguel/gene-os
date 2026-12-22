// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/preact';
import { workspace } from '../state/documents';
import { updateSettings } from '../state/settings';
import { loadInputs } from './actions';
import { GroupAskDialog } from './GroupAskDialog';

const fastaOf = (count: number) =>
  Array.from({ length: count }, (_, i) => `>seq_${i + 1}\nATGGTGAGCAAGGGCGAGGAG`).join('\n');

beforeEach(() => updateSettings({ language: 'en' }));

afterEach(() => {
  cleanup();
  for (const doc of workspace.documents.value) workspace.close(doc.id);
});

/** Starts a load of `count` records from a file, with the dialog in the page to answer the question. */
function loading(count: number) {
  render(<GroupAskDialog />);
  const file = new File([fastaOf(count)], 'plate.fasta', { type: 'text/plain' });
  return loadInputs([{ kind: 'file', file, handle: null }]);
}

describe('opening a file of many sequences', () => {
  it('asks nothing for a couple of sequences', async () => {
    await loading(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(workspace.documents.value).toHaveLength(2);
    expect(workspace.groups.value).toEqual([]);
  });

  it('asks before anything opens, and makes one group named after the file', async () => {
    const done = loading(4);
    await waitFor(() => screen.getByRole('dialog'));
    expect(workspace.documents.value).toHaveLength(0);
    expect(screen.getByText(/plate\.fasta holds 4 sequences/)).toBeTruthy();
    screen.getByRole('button', { name: 'Open as a group' }).click();
    await done;
    expect(workspace.documents.value).toHaveLength(4);
    expect(workspace.groups.value).toEqual([{ id: expect.any(String), name: 'plate' }]);
    expect(workspace.documents.value.every((doc) => doc.groupId !== null)).toBe(true);
  });

  it('opens them side by side when that is the answer', async () => {
    const done = loading(4);
    await waitFor(() => screen.getByRole('dialog'));
    screen.getByRole('button', { name: 'Open separately' }).click();
    await done;
    expect(workspace.documents.value).toHaveLength(4);
    expect(workspace.groups.value).toEqual([]);
  });
});
