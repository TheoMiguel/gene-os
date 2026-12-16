import { viewOf } from '../state/view';
import { docTabId, WORKSPACE_PANEL_ID } from './Header';
import { t } from './i18n';
import { Dock } from './studio/Dock';
import { rangeLabel } from './studio/suggest';
import { ToolRail } from './studio/ToolRail';
import { PANELS, type PanelProps } from './views';
import './studio/studio.css';

/**
 * One open sequence, laid out like an image editor: the tools on the left rail, the document on the canvas in
 * the middle, and the inspector, the proposals and the layers docked on the right.
 */
export function DocumentView({ doc }: PanelProps) {
  const { record } = doc;
  const Panel = PANELS[doc.activeTab];
  const protein = record.alphabet === 'protein';
  const selection = viewOf(doc.id).selection.value;

  return (
    <div class="studio" role="tabpanel" id={WORKSPACE_PANEL_ID} aria-labelledby={docTabId(doc.id)}>
      <ToolRail docId={doc.id} active={doc.activeTab} />
      <div class="canvas">
        <div class="canvas-head">
          <div class="doc-head">
            <h1 class="doc-title">{record.name}</h1>
            <span class="doc-meta">
              {t(protein ? 'align.what.residues' : 'doc.length', {
                length: record.seq.length.toLocaleString(),
              })}
              {protein ? '' : ` · ${t(`topology.${record.topology}`)}`} · {t(`alphabet.${record.alphabet}`)}
            </span>
          </div>
          <div class="canvas-tool">
            <span class="canvas-tool-name">{t(`tab.${doc.activeTab}`)}</span>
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
          </div>
        </div>
        <section class="tab-panel" aria-label={t(`tab.${doc.activeTab}`)} key={`${doc.id}-${doc.activeTab}`}>
          <Panel doc={doc} />
        </section>
      </div>
      <Dock doc={doc} />
    </div>
  );
}
