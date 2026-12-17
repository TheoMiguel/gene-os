import { notice } from '../actions';
import type { CopyResult } from './clipboard';
import type { SaveResult } from './download';

/**
 * Tells the user, through the status line, whether a copy worked. `what` names what went to the clipboard,
 * since a bare "copied" leaves the user guessing which of a page's buttons they hit.
 */
export function reportCopy(result: CopyResult, what?: string): void {
  if (!result.ok) {
    notice.value = { key: 'export.copyFailed', tone: 'error' };
    return;
  }
  notice.value = what
    ? { key: 'export.copiedWhat', tone: 'info', params: { what } }
    : { key: 'export.copied', tone: 'info' };
}

/** Tells the user when a save failed. A closed dialog and a finished save need no message. */
export function reportSave(result: SaveResult): void {
  if (!result.ok && result.reason === 'failed') notice.value = { key: 'export.saveFailed', tone: 'error' };
}
