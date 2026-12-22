import { signal } from '@preact/signals';
import { formatBytes } from '../genome/format';
import { type GenomeErrorCode, LARGE_FILE_BYTES } from '../genome/types';
import { workspace } from '../state/documents';
import {
  type LoadErrorCode,
  type LoadNote,
  type LoadNoteCode,
  MAX_RECORDS_PER_INPUT,
  openSequence,
  type SequenceInput,
} from '../state/openSequence';
import { settings } from '../state/settings';
import { playSound, type SoundId } from './audio/sounds';
import { pickSequenceFiles } from './filePicker';
import { type MessageKey, t } from './i18n';

/** Plays an interface sound at the user's volume, unless sounds are off. */
export function sfx(id: SoundId): void {
  const { soundOn, volume } = settings.value;
  if (soundOn) playSound(id, volume);
}

/** One translatable message: a key and its parameters, so it follows a language change. */
export interface Message {
  readonly key: MessageKey;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** The message the app's status line shows. `warn` is for work that went through, but not as the user may expect. */
export interface Notice extends Message {
  readonly tone: 'error' | 'warn' | 'info';
  /** Further sentences shown after the main one, such as each change made while reading a file. */
  readonly details?: readonly Message[];
}

export const notice = signal<Notice | null>(null);

/**
 * What changed while reading the files that were opened last, shown as a card over the page of the document
 * they opened, until the user closes it.
 */
export const loadReport = signal<{ readonly docId: string; readonly notice: Notice } | null>(null);

const ERROR_KEYS: Readonly<Record<LoadErrorCode, MessageKey>> = {
  empty: 'error.empty',
  invalidCharacters: 'error.invalidCharacters',
  accessionNeedsNetwork: 'error.accessionNeedsNetwork',
  unknownFormat: 'error.unknownFormat',
  malformed: 'error.malformed',
  readFailed: 'error.readFailed',
  rawReads: 'error.rawReads',
  tooLargeNotFasta: 'error.tooLargeNotFasta',
  badGzip: 'error.badGzip',
  strayCharacters: 'error.strayCharacters',
};

const GENOME_ERROR_KEYS: Readonly<Record<GenomeErrorCode, MessageKey>> = {
  notFasta: 'genome.error.notFasta',
  badGzip: 'genome.error.badGzip',
  readFailed: 'genome.error.readFailed',
  badQuery: 'genome.error.badQuery',
};

export const genomeErrorKey = (error: GenomeErrorCode) => GENOME_ERROR_KEYS[error];

const LIMIT = { limit: formatBytes(LARGE_FILE_BYTES) };

const NOTE_KEYS: Readonly<Record<LoadNoteCode, MessageKey>> = {
  several_records: 'load.note.severalRecords',
  records_not_opened: 'load.note.recordsNotOpened',
  record_skipped: 'load.note.recordSkipped',
  mixed_t_u: 'load.note.mixedTU',
  characters_removed: 'load.note.charactersRemoved',
  content_ignored: 'load.note.contentIgnored',
  length_mismatch: 'load.note.lengthMismatch',
  location_dropped: 'load.note.locationDropped',
  location_simplified: 'load.note.locationSimplified',
  location_fixed: 'load.note.locationFixed',
};

/** The input a note came from, named the way the notice names it. */
type NotedInput = { readonly name: string | null; readonly notes: readonly LoadNote[] };

/**
 * The notice for inputs that opened but were read with changes: one heading naming the input (or saying there
 * were several), then one sentence per change.
 */
export function loadNotesNotice(noted: readonly NotedInput[]): Notice | null {
  const first = noted[0];
  if (!first) return null;
  const heading: Message =
    noted.length > 1
      ? { key: 'load.notesMany' }
      : first.name === null
        ? { key: 'load.notesPaste' }
        : { key: 'load.notesFile', params: { name: first.name } };
  return {
    ...heading,
    tone: 'warn',
    details: noted.flatMap(({ notes }) =>
      notes.map(({ code, count }) => ({
        key: NOTE_KEYS[code],
        params: { count: count.toLocaleString(), max: MAX_RECORDS_PER_INPUT },
      })),
    ),
  };
}

const reportGenomeFailure = (error: GenomeErrorCode) => {
  notice.value = { key: GENOME_ERROR_KEYS[error], tone: 'error' };
  sfx('error');
};

/** Opens each input as a document. Returns true when every input loaded. */
export async function loadInputs(inputs: readonly SequenceInput[]): Promise<boolean> {
  let failure: { readonly error: LoadErrorCode; readonly detail?: string | undefined } | null = null;
  const noted: NotedInput[] = [];
  for (const input of inputs) {
    const result = await openSequence(input, reportGenomeFailure);
    if (!result.ok) failure = result;
    else if ('notes' in result && result.notes.length > 0)
      noted.push({ name: input.kind === 'file' ? input.file.name : null, notes: result.notes });
  }
  notice.value = failure
    ? {
        key: ERROR_KEYS[failure.error],
        tone: 'error',
        params: { ...LIMIT, characters: failure.detail ?? '' },
      }
    : null;
  const report = loadNotesNotice(noted);
  const docId = workspace.activeId.value;
  loadReport.value = report && docId !== null ? { docId, notice: report } : null;
  sfx(failure ? 'error' : 'loaded');
  return failure === null;
}

/** Shows the system file dialog and opens the chosen files. */
export async function openFilesFromPicker(): Promise<void> {
  const picked = await pickSequenceFiles(t('newSeq.fileTypes'));
  if (picked.length > 0) await loadInputs(picked.map(({ file, handle }) => ({ kind: 'file', file, handle })));
}

export function showNewSequence(): void {
  workspace.showNewSequence();
  sfx('tab');
}

/** Opens the Export page of the active document; with none open it does nothing. */
export function openExportPanel(): void {
  const id = workspace.activeId.value;
  if (id === null) return;
  workspace.setActiveTab(id, 'export');
  sfx('tab');
}

/** Closes the active document; with none open it does nothing. */
export function closeActiveDocument(): void {
  const id = workspace.activeId.value;
  if (id === null) return;
  workspace.close(id);
  sfx('click');
}
