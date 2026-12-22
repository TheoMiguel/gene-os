// @vitest-environment jsdom
import { readSequenceText } from '../formats';
import { serializeProject } from '../project/file';
import { captureProject } from '../project/snapshot';
import { workspace } from '../state/documents';
import { updateSettings } from '../state/settings';
import { notice } from './actions';
import { isProjectFile, openDroppedFiles } from './launchFiles';

const recordOf = (name: string) => {
  const read = readSequenceText(`>${name}\nATGGTGAGCAAGGGCGAGGAGCTG`);
  if (!read.ok || !read.records[0]) throw new Error('fixture failed');
  return read.records[0];
};

const launched = (name: string, text: string) => [{ file: new File([text], name), handle: null }];

beforeEach(() => {
  updateSettings({ language: 'en' });
  notice.value = null;
  for (const doc of workspace.documents.value) workspace.close(doc.id);
});

describe('files the system opens with GENE_OS', () => {
  it('knows a project by its extension', () => {
    expect(isProjectFile('plate.geneos')).toBe(true);
    expect(isProjectFile('PLATE.GENEOS')).toBe(true);
    expect(isProjectFile('plate.fasta')).toBe(false);
  });

  it('opens a project file as a workspace', async () => {
    workspace.open(recordOf('saved'));
    const text = serializeProject(captureProject());
    for (const doc of workspace.documents.value) workspace.close(doc.id);

    await openDroppedFiles(launched('plate.geneos', text));
    expect(workspace.sequences.value.map((doc) => doc.record.name)).toEqual(['saved']);
    expect(notice.value?.key).toBe('project.opened');
  });

  it('opens anything else as a sequence', async () => {
    await openDroppedFiles(launched('one.fasta', '>one\nACGTACGTAA'));
    expect(workspace.sequences.value.map((doc) => doc.record.name)).toEqual(['one']);
  });

  it('says so when the file is not a project at all', async () => {
    await openDroppedFiles(launched('broken.geneos', 'not json'));
    expect(workspace.documents.value).toEqual([]);
    expect(notice.value?.tone).toBe('error');
  });
});

describe('a project dropped on the window', () => {
  it('opens as a workspace, the same as one the system hands over', async () => {
    workspace.open(recordOf('dropped'));
    const text = serializeProject(captureProject());
    for (const doc of workspace.documents.value) workspace.close(doc.id);

    await openDroppedFiles([{ file: new File([text], 'bench.geneos'), handle: null }]);
    expect(workspace.sequences.value.map((doc) => doc.record.name)).toEqual(['dropped']);
  });
});
