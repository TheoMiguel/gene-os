import { workspace } from '../../state/documents';
import { viewOf } from '../../state/view';
import { notice } from '../actions';
import { t } from '../i18n';
import { rangeLabel } from './suggest';

/** Caret and selection readout of the active sequence, the way an image editor shows the cursor position. */
function Position() {
  const doc = workspace.activeSequence.value;
  if (!doc) return null;
  const view = viewOf(doc.id);
  const selection = view.selection.value;
  return (
    <span class="status-position">
      {selection
        ? t('studio.statusSelection', {
            range: rangeLabel(selection),
            length: (selection.end - selection.start).toLocaleString(),
          })
        : t('studio.statusCaret', { position: (view.caret.value + 1).toLocaleString() })}
    </span>
  );
}

/**
 * The bar across the bottom of the window: where the caret is, what is selected, and the latest message.
 * Messages live here rather than over the canvas, so nothing the user is reading is covered.
 */
export function StatusBar() {
  const doc = workspace.activeDocument.value;
  // With no document open, the load page shows its errors beside the paste box, so they are not repeated here.
  const current = notice.value?.tone === 'error' && !doc ? null : notice.value;
  const text = current
    ? [current, ...(current.details ?? [])].map(({ key, params }) => t(key, params)).join(' ')
    : '';
  return (
    <footer class="status-bar">
      <span class="status-doc">
        {doc ? (doc.kind === 'sequence' ? doc.record.name : doc.file.name) : t('studio.noDocument')}
      </span>
      <Position />
      <div class={current ? `status-line ${current.tone}` : 'status-line'} role="status" aria-live="polite">
        {current && (
          <>
            <span title={text}>{text}</span>
            <button
              type="button"
              class="status-dismiss"
              aria-label={t('status.dismiss')}
              onClick={() => (notice.value = null)}
            >
              ×
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
