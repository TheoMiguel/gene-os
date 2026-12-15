import { signal } from '@preact/signals';
import { formatBytes } from '../genome/format';
import { type GenomeErrorCode, LARGE_FILE_BYTES } from '../genome/types';
import { workspace } from '../state/documents';
import { type LoadErrorCode, openSequence, type SequenceInput } from '../state/openSequence';
import { settings } from '../state/settings';
import { playSound, type SoundId } from './audio/sounds';
import { pickSequenceFiles } from './filePicker';
import { type MessageKey, t } from './i18n';

/** Plays an interface sound at the user's volume, unless sounds are off. */
export function sfx(id: SoundId): void {
  const { soundOn, volume } = settings.value;
  if (soundOn) playSound(id, volume);
}

/** The message the app's status line shows, as a key so it follows a language change. */
export interface Notice {
  readonly key: MessageKey;
  readonly tone: 'error' | 'info';
  readonly params?: Readonly<Record<string, string | number>>;
}

export const notice = signal<Notice | null>(null);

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
};

const GENOME_ERROR_KEYS: Readonly<Record<GenomeErrorCode, MessageKey>> = {
  notFasta: 'genome.error.notFasta',
  badGzip: 'genome.error.badGzip',
  readFailed: 'genome.error.readFailed',
  badQuery: 'genome.error.badQuery',
};

export const genomeErrorKey = (error: GenomeErrorCode) => GENOME_ERROR_KEYS[error];

const LIMIT = { limit: formatBytes(LARGE_FILE_BYTES) };

const reportGenomeFailure = (error: GenomeErrorCode) => {
  notice.value = { key: GENOME_ERROR_KEYS[error], tone: 'error' };
  sfx('error');
};

/** Opens each input as a document. Returns true when every input loaded. */
export async function loadInputs(inputs: readonly SequenceInput[]): Promise<boolean> {
  let failure: LoadErrorCode | null = null;
  for (const input of inputs) {
    const result = await openSequence(input, reportGenomeFailure);
    if (!result.ok) failure = result.error;
  }
  notice.value = failure ? { key: ERROR_KEYS[failure], tone: 'error', params: LIMIT } : null;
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

/** Closes the active document; with none open it does nothing. */
export function closeActiveDocument(): void {
  const id = workspace.activeId.value;
  if (id === null) return;
  workspace.close(id);
  sfx('click');
}
