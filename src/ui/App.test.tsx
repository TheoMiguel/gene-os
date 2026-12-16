// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { workspace } from '../state/documents';
import { bindThemeToDocument, SETTINGS_STORAGE_KEY, settings, updateSettings } from '../state/settings';
import { App } from './App';

beforeAll(() => {
  // jsdom has no 2D canvas; the background then renders an empty canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

beforeEach(() => {
  updateSettings({ language: 'en' });
});

afterEach(() => {
  cleanup();
  for (const doc of workspace.documents.value) workspace.close(doc.id);
});

async function paste(fasta: string) {
  fireEvent.input(screen.getByRole('textbox', { name: 'Sequence or accession' }), {
    target: { value: fasta },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Load sequence' }));
}

/** The side menu, where the open sequences and the settings now live. */
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Open the menu' }));
const closeMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Close the menu' }));
const menuDocs = () => [...document.querySelectorAll('.menu-doc-name')] as HTMLElement[];
const menuDocNames = () => menuDocs().map((doc) => doc.textContent);
const activeMenuDoc = () =>
  menuDocs().find((doc) => doc.getAttribute('aria-current') === 'page')?.textContent;
/** Clicks the open sequence `index` in the menu, which also closes the menu. */
const pickDoc = (index: number) => fireEvent.click(menuDocs()[index] as HTMLElement);

async function openTwo() {
  render(<App />);
  await paste('>alpha\nACGTACGT');
  await screen.findByRole('heading', { name: 'alpha', level: 1 });
  openMenu();
  fireEvent.click(screen.getByRole('button', { name: '+ New sequence' }));
  await paste('>beta\nGGCCAATT');
  await screen.findByRole('heading', { name: 'beta', level: 1 });
}

describe('open sequences in the side menu', () => {
  it('shows the new-sequence view when nothing is open', () => {
    render(<App />);
    openMenu();
    expect(menuDocs()).toHaveLength(0);
    closeMenu();
    expect(screen.getByRole('textbox', { name: 'Sequence or accession' })).toBeTruthy();
  });

  it('lists every loaded sequence and marks the newest, whose details fill the top bar', async () => {
    await openTwo();
    openMenu();
    expect(menuDocNames()).toEqual(['alpha', 'beta']);
    expect(activeMenuDoc()).toBe('beta');
    closeMenu();
    expect(screen.getByText('8 bp · Linear · DNA')).toBeTruthy();
  });

  it('switches to the sequence picked in the menu, and closes the menu with it', async () => {
    await openTwo();
    openMenu();
    pickDoc(0);
    expect(await screen.findByRole('heading', { name: 'alpha', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Main menu' })).toBeNull();
  });

  it('closes a sequence with its × button and activates the neighbour', async () => {
    await openTwo();
    openMenu();
    pickDoc(0);
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Close alpha' }));
    await waitFor(() => expect(menuDocNames()).toEqual(['beta']));
    expect(activeMenuDoc()).toBe('beta');
  });

  it('Ctrl+W closes the active sequence and Ctrl+N opens the new-sequence view', async () => {
    await openTwo();
    fireEvent.keyDown(window, { key: 'w', ctrlKey: true });
    openMenu();
    await waitFor(() => expect(menuDocNames()).toEqual(['alpha']));
    closeMenu();

    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    expect(await screen.findByRole('textbox', { name: 'Sequence or accession' })).toBeTruthy();
    openMenu();
    expect(activeMenuDoc()).toBeUndefined();
  });

  it('keeps one tool per document', async () => {
    await openTwo();
    const tool = (name: string) => screen.getByRole('button', { name });
    fireEvent.click(tool('Primers & PCR'));
    expect(tool('Primers & PCR').getAttribute('aria-pressed')).toBe('true');

    openMenu();
    pickDoc(0);
    await screen.findByRole('heading', { name: 'alpha', level: 1 });
    expect(tool('Summary').getAttribute('aria-pressed')).toBe('true');

    openMenu();
    pickDoc(1);
    await screen.findByRole('heading', { name: 'beta', level: 1 });
    expect(tool('Primers & PCR').getAttribute('aria-pressed')).toBe('true');
  });

  it('opens a dropped file and reports text that is not a sequence', async () => {
    render(<App />);
    const file = new File(['>dropped\nATGC'], 'dropped.fasta');
    fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(await screen.findByRole('heading', { name: 'dropped', level: 1 })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    await paste('hello, world! 42% of notes are not sequences.');
    expect(await screen.findByText(/format was not recognised/)).toBeTruthy();
    openMenu();
    expect(menuDocs()).toHaveLength(1);
  });
});

describe('settings in the side menu', () => {
  it('opens the menu, unfolds the settings and closes on Escape', async () => {
    render(<App />);
    const button = screen.getByRole('button', { name: 'Open the menu' });
    button.focus();
    fireEvent.click(button);
    const menu = await screen.findByRole('dialog', { name: 'Main menu' });
    expect(menu.contains(document.activeElement)).toBe(true);
    // The settings start folded away.
    expect(screen.queryByRole('radio', { name: 'Español' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'System config' }));
    expect(screen.getByRole('radio', { name: 'Español' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Main menu' })).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it('switches the language at once and persists the choice', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Open the menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'System config' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Español' }));

    expect(await screen.findByRole('dialog', { name: 'Menú principal' })).toBeTruthy();
    expect(settings.value.language).toBe('es');
    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}').language).toBe('es');
  });

  it('sets the luminosity on the document root for the design tokens', async () => {
    const unbind = bindThemeToDocument(document.documentElement);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Open the menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'System config' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Dusk' }));
    expect(document.documentElement.dataset.luminosity).toBe('dusk');
    unbind();
  });
});
