import { formatBytes } from '../genome/format';
import { documentName, workspace } from '../state/documents';
import { viewOf } from '../state/view';
import { t } from './i18n';
import { Logo } from './Logo';
import { rangeLabel } from './studio/suggest';

/** DOM id of the button that opens the side menu, which labels the workspace panel. */
export const docTabId = (_docId: string) => 'menu-button';
export const WORKSPACE_PANEL_ID = 'workspace-panel';

/** The open sequence's name and what it is: length, topology and alphabet. */
function DocumentLine() {
  const doc = workspace.activeDocument.value;
  if (!doc) return <span class="bar-empty">{t('studio.noDocument')}</span>;
  if (doc.kind === 'genome') {
    const compression = doc.index ? t(`genome.compression.${doc.index.compression}`) : null;
    return (
      <>
        <h1 class="doc-title">{documentName(doc)}</h1>
        <span class="doc-meta">
          {[t('genome.kind'), formatBytes(doc.file.size), compression].filter(Boolean).join(' · ')}
        </span>
      </>
    );
  }
  const { record } = doc;
  const protein = record.alphabet === 'protein';
  const selection = viewOf(doc.id).selection.value;
  // The accession is how a record is cited, so it belongs with the name rather than buried in the summary.
  const accession = (record.metadata.accession ?? '').trim();
  return (
    <>
      <h1 class="doc-title">
        {record.name}
        {accession !== '' && <span class="doc-accession">{accession}</span>}
      </h1>
      <span class="doc-meta">
        {t(protein ? 'align.what.residues' : 'doc.length', { length: record.seq.length.toLocaleString() })}
        {protein ? '' : ` · ${t(`topology.${record.topology}`)}`} · {t(`alphabet.${record.alphabet}`)}
      </span>
      {selection && (
        <button
          type="button"
          class="canvas-selection"
          title={t('studio.clearSelection')}
          onClick={() => viewOf(doc.id).clearSelection()}
        >
          {t('studio.selectionChip', {
            range: rangeLabel(selection),
            length: (selection.end - selection.start).toLocaleString(),
          })}
          <span aria-hidden="true"> ×</span>
        </button>
      )}
    </>
  );
}

/**
 * The top bar: the logo, which is the button for the side menu, and then the open sequence itself — its name,
 * its size and what is selected. The tabs, the settings and the exports moved out of here, so the bar says
 * what the user is working on rather than what the app can do.
 */
export function Header({ menuOpen, onToggleMenu }: { menuOpen: boolean; onToggleMenu: () => void }) {
  return (
    <header class="top-bar">
      <button
        type="button"
        id="menu-button"
        class={menuOpen ? 'menu-btn active' : 'menu-btn'}
        aria-label={t('menu.open')}
        title={t('menu.open')}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={onToggleMenu}
      >
        <Logo size={26} />
      </button>
      <div class="bar-divider" />
      <div class="bar-doc">
        <DocumentLine />
      </div>
    </header>
  );
}
