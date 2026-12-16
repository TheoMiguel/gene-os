import { viewOf } from '../state/view';
import { docTabId, WORKSPACE_PANEL_ID } from './Header';
import { t } from './i18n';
import { hasMap, MapPane } from './studio/MapPane';
import { ProposalBar } from './studio/ProposalBar';
import { studioStateOf } from './studio/state';
import { rangeLabel } from './studio/suggest';
import { ToolStrip } from './studio/ToolStrip';
import { PANELS, type PanelProps } from './views';
import { clampRatio, Splitter } from './views/sequence/Splitter';
import './studio/studio.css';

/**
 * One open sequence, laid out like an image editor: the tools in a row at the top, the map of the molecule
 * along the left of the canvas whatever tool is in use, and the tool's own page beside it, led by the
 * proposals that tool can act on.
 */
export function DocumentView({ doc }: PanelProps) {
  const { record } = doc;
  const Panel = PANELS[doc.activeTab];
  const protein = record.alphabet === 'protein';
  const view = viewOf(doc.id);
  const selection = view.selection.value;
  const studio = studioStateOf(doc.id);
  const mapped = hasMap(doc);
  const showMap = mapped && studio.mapOpen.value;

  return (
    <div class="studio" role="tabpanel" id={WORKSPACE_PANEL_ID} aria-labelledby={docTabId(doc.id)}>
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
        {selection && (
          <button
            type="button"
            class="canvas-selection"
            title={t('studio.clearSelection')}
            onClick={() => view.clearSelection()}
          >
            {t('studio.selectionChip', {
              range: rangeLabel(selection),
              length: (selection.end - selection.start).toLocaleString(),
            })}
            <span aria-hidden="true"> ×</span>
          </button>
        )}
      </div>
      <ToolStrip
        docId={doc.id}
        active={doc.activeTab}
        map={
          mapped
            ? {
                open: studio.mapOpen.value,
                onToggle: () => {
                  studio.mapOpen.value = !studio.mapOpen.value;
                },
              }
            : undefined
        }
      />
      <div
        class={showMap ? 'studio-body with-map' : 'studio-body'}
        style={showMap ? { '--map-col': `${(studio.mapShare.value * 100).toFixed(2)}%` } : undefined}
      >
        {showMap && (
          <>
            <div class="map-col">
              <MapPane doc={doc} />
            </div>
            <Splitter
              orientation="vertical"
              ratio={studio.mapShare.value}
              label={t('studio.mapWidth')}
              onChange={(ratio) => {
                studio.mapShare.value = clampRatio(ratio);
              }}
            />
          </>
        )}
        <section class="tool-panel" aria-label={t(`tab.${doc.activeTab}`)}>
          <ProposalBar doc={doc} tool={doc.activeTab} />
          <div class="tab-panel" key={`${doc.id}-${doc.activeTab}`}>
            <Panel doc={doc} />
          </div>
        </section>
      </div>
    </div>
  );
}
