import { shownTab } from '../state/documents';
import { docTabId, WORKSPACE_PANEL_ID } from './Header';
import { t } from './i18n';
import { hasMap } from './studio/MapPane';
import { LoadReportCard, ProposalBar } from './studio/ProposalBar';
import { SidePanel } from './studio/SidePanel';
import { studioStateOf } from './studio/state';
import { PANELS, type PanelProps } from './views';
import { clampRatio, Splitter } from './views/sequence/Splitter';
import './studio/studio.css';

/**
 * One open sequence, laid out like an image editor: the tools and the map of the molecule down the left of
 * the canvas whatever tool is in use, and the tool's own page beside them, led by the proposals that tool can
 * act on. The document's name and size live in the top bar, so the canvas is all work.
 */
export function DocumentView({ doc }: PanelProps) {
  const tab = shownTab(doc);
  const Panel = PANELS[tab];
  const studio = studioStateOf(doc.id);
  const wide = hasMap(doc) && studio.mapOpen.value;

  return (
    <div class="studio" role="tabpanel" id={WORKSPACE_PANEL_ID} aria-labelledby={docTabId(doc.id)}>
      <div
        class={wide ? 'studio-body with-map' : 'studio-body'}
        style={wide ? { '--map-col': `${(studio.mapShare.value * 100).toFixed(2)}%` } : undefined}
      >
        <SidePanel doc={doc} />
        {wide && (
          <Splitter
            orientation="vertical"
            ratio={studio.mapShare.value}
            label={t('studio.mapWidth')}
            onChange={(ratio) => {
              studio.mapShare.value = clampRatio(ratio);
            }}
          />
        )}
        <section class="tool-panel" aria-label={t(`tab.${tab}`)}>
          <div class="proposal-stack">
            <LoadReportCard doc={doc} />
            <ProposalBar doc={doc} tool={tab} />
          </div>
          <div class="tab-panel" key={`${doc.id}-${tab}`}>
            <Panel doc={doc} />
          </div>
        </section>
      </div>
    </div>
  );
}
