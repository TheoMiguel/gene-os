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
    const doc: SeqDocument = {
      kind: 'sequence',
      id: 'd1',
      record: protein,
      activeTab: 'cloning',
      groupId: null,
    };
    expect(shownTab(doc)).toBe('summary');
    expect(shownTab({ ...doc, record: dna })).toBe('cloning');
  });
});

describe('groups', () => {
  const three = () => {
    const store = createDocumentStore();
    const a = store.open({ ...dna, name: 'a' });
    const b = store.open({ ...dna, name: 'b' });
    const c = store.open({ ...dna, name: 'c' });
    return { store, a, b, c };
  };
  const namesOf = (store: ReturnType<typeof createDocumentStore>) =>
    store.documents.value.map((doc) => (doc.kind === 'sequence' ? doc.record.name : ''));

  it('puts two sequences in a group named after the one dropped on', () => {
    const { store, a, c } = three();
    const groupId = store.group(c, a);
    expect(groupId).not.toBeNull();
    expect(store.groups.value).toEqual([{ id: groupId, name: 'a' }]);
    expect(store.find(a)?.groupId).toBe(groupId);
    expect(store.find(c)?.groupId).toBe(groupId);
  });

  it('moves the sequence next to the group, so a group stays together in tab order', () => {
    const { store, a, c } = three();
    store.group(c, a);
    expect(namesOf(store)).toEqual(['a', 'c', 'b']);
  });

  it('takes a third sequence into the group that is already there', () => {
    const { store, a, b, c } = three();
    const groupId = store.group(c, a);
    expect(store.group(b, c)).toBe(groupId);
    expect(store.groups.value).toHaveLength(1);
    expect(namesOf(store)).toEqual(['a', 'c', 'b']);
  });

  it('refuses to group a sequence with itself', () => {
    const { store, a } = three();
    expect(store.group(a, a)).toBeNull();
    expect(store.groups.value).toEqual([]);
  });

  it('drops the group when taking one out would leave a single member', () => {
    const { store, a, c } = three();
    const groupId = store.group(c, a) as string;
    store.ungroup(c);
    expect(store.groups.value).toEqual([]);
    expect(store.find(a)?.groupId).toBeNull();
    expect(store.find(c)?.groupId).toBeNull();
    expect(groupId).toMatch(/^group-/);
  });

  it('keeps the group when it still has two members', () => {
    const { store, a, b, c } = three();
    const groupId = store.group(c, a);
    store.group(b, a);
    store.ungroup(b);
    expect(store.groups.value).toEqual([{ id: groupId, name: 'a' }]);
    expect(store.find(b)?.groupId).toBeNull();
  });

  it('drops the group when closing a member leaves one behind', () => {
    const { store, a, c } = three();
    store.group(c, a);
    store.close(c);
    expect(store.groups.value).toEqual([]);
    expect(store.find(a)?.groupId).toBeNull();
  });

  it('closes every sequence of a group at once', () => {
    const { store, a, b, c } = three();
    store.group(c, a);
    store.group(b, a);
    const groupId = store.groups.value[0]?.id as string;
    store.closeGroup(groupId);
    expect(store.documents.value).toEqual([]);
  });

  it('renames a group, and refuses an empty name', () => {
    const { store, a, c } = three();
    const groupId = store.group(c, a) as string;
    store.renameGroup(groupId, '  plate 1  ');
    expect(store.groups.value[0]?.name).toBe('plate 1');
    store.renameGroup(groupId, '   ');
    expect(store.groups.value[0]?.name).toBe('plate 1');
  });
});
