// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { readSequenceText } from '../formats';
import { workspace } from '../state/documents';
import { updateSettings } from '../state/settings';
import { SideMenu } from './SideMenu';

const recordOf = (name: string) => {
  const read = readSequenceText(`>${name}\nATGGTGAGCAAGGGCGAGGAGCTG\n`);
  if (!read.ok || !read.records[0]) throw new Error('fixture failed');
  return read.records[0];
};

beforeEach(() => updateSettings({ language: 'en' }));

afterEach(() => {
  cleanup();
  for (const doc of workspace.documents.value) workspace.close(doc.id);
});

/** Opens `names` as documents and renders the menu. */
function menuWith(...names: readonly string[]) {
  const ids = open(...names);
  render(<SideMenu onClose={() => {}} />);
  return ids;
}

/** Opens `names` as documents without rendering, for a menu that should start with a group already made. */
const open = (...names: readonly string[]) => names.map((name) => workspace.open(recordOf(name)));

const rowOf = (name: string) => screen.getByRole('button', { name }).closest('li') as HTMLElement;

describe('grouping sequences in the menu', () => {
  it('makes a group of two when one sequence is dropped on another', () => {
    menuWith('alpha', 'beta');
    fireEvent.dragStart(rowOf('beta'));
    fireEvent.drop(rowOf('alpha'));
    expect(workspace.groups.value).toHaveLength(1);
    expect(workspace.groups.value[0]?.name).toBe('alpha');
    expect(screen.getByText('2 sequences')).toBeTruthy();
  });

  it('leaves the sequences alone when one is dropped on itself', () => {
    menuWith('alpha', 'beta');
    fireEvent.dragStart(rowOf('alpha'));
    fireEvent.drop(rowOf('alpha'));
    expect(workspace.groups.value).toEqual([]);
  });

  it('groups without a mouse: pick a sequence up, then put it on another', () => {
    menuWith('alpha', 'beta');
    fireEvent.click(screen.getByRole('button', { name: 'Pick beta up to put it in a group' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put beta in a group with alpha' }));
    expect(workspace.groups.value).toHaveLength(1);
    expect(workspace.documents.value.every((doc) => doc.groupId !== null)).toBe(true);
  });

  it('takes a sequence back out of its group', () => {
    const [a, b, c] = open('alpha', 'beta', 'gamma');
    workspace.group(b as string, a as string);
    workspace.group(c as string, a as string);
    render(<SideMenu onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take gamma out of its group' }));
    expect(workspace.find(c as string)?.groupId).toBeNull();
    expect(workspace.groups.value).toHaveLength(1);
  });

  it('asks before closing a whole group, and closes it when that is confirmed', () => {
    const [a, b] = open('alpha', 'beta');
    workspace.group(b as string, a as string);
    render(<SideMenu onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close the group alpha and its 2 sequences' }));
    expect(workspace.documents.value).toHaveLength(2);
    expect(screen.getByText('Close alpha and its 2 sequences?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close all' }));
    expect(workspace.documents.value).toEqual([]);
  });

  it('keeps the group when the question is answered no', () => {
    const [a, b] = open('alpha', 'beta');
    workspace.group(b as string, a as string);
    render(<SideMenu onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close the group alpha and its 2 sequences' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }));
    expect(workspace.documents.value).toHaveLength(2);
    expect(screen.getByText('2 sequences')).toBeTruthy();
  });
});
