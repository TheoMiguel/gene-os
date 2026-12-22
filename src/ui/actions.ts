import { signal } from '@preact/signals';
import type { SeqRecord } from '../engine/types';
import { formatBytes } from '../genome/format';
import { type GenomeErrorCode, LARGE_FILE_BYTES } from '../genome/types';
import { type OpenProjectResult, openProjectFile } from '../project/file';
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
  trace_incomplete: 'load.note.traceIncomplete',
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

/** From this many sequences in one input, GENE_OS asks whether they should open as one group. */
export const GROUP_ASK_RECORDS = 3;

/** The question a multi-record input raises, while it waits for the answer. */
export interface GroupAsk {
  /** The file the sequences came from, or the words for a paste. */
  readonly source: string;
  readonly count: number;
  readonly answer: (asGroup: boolean) => void;
}

export const groupAsk = signal<GroupAsk | null>(null);

/**
 * Whether anything is listening for the question. Without the dialog mounted — a test, a script — a file with
 * many records opens as separate sequences rather than waiting for an answer that cannot come.
 */
let asking = false;

/** Called by the dialog while it is in the page. */
export function listenForGroupAsk(on: boolean): void {
  asking = on;
  if (!on) groupAsk.value?.answer(false);
}

const askToGroup = (source: string, count: number): Promise<boolean> =>
  new Promise((resolve) => {
    groupAsk.value = {
      source,
      count,
      answer: (asGroup) => {
        groupAsk.value = null;
        resolve(asGroup);
      },
    };
  });

/** A file name without its extensions, which is what a group made from that file is called. */
const groupNameOf = (source: string) => source.replace(/\.[^.]+(\.(gz|bgz))?$/i, '') || source;

/**
 * Opens the records of one input. A handful of sequences open as they always have, one tab each; from
 * `GROUP_ASK_RECORDS` up the user is asked first whether they belong together, and a yes puts them in one group
 * named after the file, which the top bar then shows as tabs.
 */
async function openRecords(records: readonly SeqRecord[], input: SequenceInput): Promise<void> {
  const source = input.kind === 'file' ? input.file.name : t('group.ask.paste');
  const asGroup =
    asking && records.length >= GROUP_ASK_RECORDS ? await askToGroup(source, records.length) : false;
  const ids = records.map((record) => workspace.open(record));
  const [first, ...rest] = ids;
  if (!asGroup || first === undefined || rest.length === 0) return;
  let groupId: string | null = null;
  for (const id of rest) groupId = workspace.group(id, first) ?? groupId;
  if (groupId !== null) workspace.renameGroup(groupId, groupNameOf(source));
  workspace.activate(first);
}

/** Opens each input as a document. Returns true when every input loaded. */
export async function loadInputs(inputs: readonly SequenceInput[]): Promise<boolean> {
  let failure: { readonly error: LoadErrorCode; readonly detail?: string | undefined } | null = null;
  const noted: NotedInput[] = [];
  for (const input of inputs) {
    const result = await openSequence(input, reportGenomeFailure, openRecords);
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

/**
 * Opens a project file the user chose, or that the system handed to the app, and says how it went. The whole
 * workspace changes, so the outcome always leaves a message.
 */
export async function openProjectFrom(file: File): Promise<OpenProjectResult> {
  const result = await openProjectFile(file);
  notice.value = result.ok
    ? { key: result.skipped > 0 ? 'project.openedSkipped' : 'project.opened', tone: 'info' }
    : {
        key: `project.${result.reason === 'notJson' ? 'notProject' : result.reason}` as MessageKey,
        tone: 'error',
      };
  sfx(result.ok ? 'loaded' : 'error');
  return result;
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
