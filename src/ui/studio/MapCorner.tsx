import type { SeqDocument } from '../../state/documents';
import { type AnalysisTab, workspace } from '../../state/documents';
import { sfx } from '../actions';
import { t } from '../i18n';
import { ToolIcon } from './ToolStrip';

/** The tools that live in the map's corner rather than in the row above it. */
export const CORNER_TOOLS: readonly AnalysisTab[] = ['libraries', 'export'];

/**
 * Libraries and Export, in the bottom corner of the map. They are the two tools that are about the file
 * rather than about the sequence, so they sit apart from the row of analyses, in the corner the picture's
 * own save buttons used to hold: saving a picture now belongs to the Export page, with everything else the
 * workspace writes out.
 */
export function MapCorner({ doc }: { readonly doc: SeqDocument }) {
  return (
    <div class="map-corner">
      {CORNER_TOOLS.map((tool) => {
        const label = t(`tab.${tool}`);
        const active = doc.activeTab === tool;
        return (
          <button
            key={tool}
            type="button"
            class={active ? 'map-corner-btn active' : 'map-corner-btn'}
            aria-pressed={active}
            onClick={() => {
              if (!active) sfx('tab');
              workspace.setActiveTab(doc.id, tool);
            }}
          >
            <ToolIcon tool={tool} />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
