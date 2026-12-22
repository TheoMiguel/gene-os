// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { readSequenceText } from '../formats';
import { workspace } from '../state/documents';
import { updateSettings } from '../state/settings';
import { Header } from './Header';

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

beforeEach(() => updateSettings({ language: 'en' }));

afterEach(() => {
  cleanup();
  for (const doc of workspace.sequences.value) workspace.close(doc.id);
});

function metaOf(fasta: string, topology?: 'circular') {
  const read = readSequenceText(fasta);
  if (!read.ok || !read.records[0]) throw new Error('fixture failed');
  const record = topology ? { ...read.records[0], topology } : read.records[0];
  const id = workspace.open(record);
  const doc = workspace.sequences.value.find((d) => d.id === id);
  if (!doc) throw new Error('document missing');
  workspace.activate(id);
  const view = render(<Header menuOpen={false} onToggleMenu={() => {}} />);
  return view.container.querySelector('.doc-meta')?.textContent?.replace(/\s+/g, ' ').trim();
}

describe('document header', () => {
  it('gives a protein in amino acids and shows no topology', () => {
    expect(metaOf('>prot\nMKVLAAGIVGLLLAQPSMA')).toBe('19 aa · Protein');
  });

  it('gives a nucleotide record in bp with its topology', () => {
    expect(metaOf('>plas\nACGTACGTACGTACGTAAGG', 'circular')).toBe('20 bp · Circular · DNA');
  });
});

describe('the tabs of a group', () => {
  const openNamed = (name: string) => {
    const read = readSequenceText(`>${name}\nATGGTGAGCAAGGGCGAGGAG`);
    if (!read.ok || !read.records[0]) throw new Error('fixture failed');
    return workspace.open(read.records[0]);
  };

  it('are not in the bar for a sequence that stands alone', () => {
    openNamed('alone');
    render(<Header menuOpen={false} onToggleMenu={() => {}} />);
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('name every sequence of the group and mark the open one', () => {
    const a = openNamed('alpha');
    const b = openNamed('beta');
    workspace.group(b, a);
    workspace.activate(a);
    render(<Header menuOpen={false} onToggleMenu={() => {}} />);
    expect(screen.getByRole('tablist', { name: 'Sequences in alpha' })).toBeTruthy();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['alpha', 'beta']);
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false']);
  });

  it('open the sequence that is clicked, and only its details show', () => {
    const a = openNamed('alpha');
    const b = openNamed('beta');
    workspace.group(b, a);
    workspace.activate(a);
    const view = render(<Header menuOpen={false} onToggleMenu={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'beta' }));
    expect(workspace.activeId.value).toBe(b);
    expect(view.container.querySelector('.doc-title')?.textContent).toContain('beta');
  });
});
