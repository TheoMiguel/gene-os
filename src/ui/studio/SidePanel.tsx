import type { SeqDocument } from '../../state/documents';
import { sfx } from '../actions';
import { t } from '../i18n';
import { MapActions } from './MapActions';
import { hasMap, MapPane } from './MapPane';
import { studioStateOf } from './state';
import { ToolStrip } from './ToolStrip';

/**
 * The left column of the canvas: the tools across the top of the map, the map itself, and the shortcuts that
 * appear on it while a region is selected. Folding the map leaves the tools, now a column of icons, so the
 * tool page can have the whole canvas without the tools going anywhere.
 */
export function SidePanel({ doc }: { readonly doc: SeqDocument }) {
  const studio = studioStateOf(doc.id);
  const mapped = hasMap(doc);
  const open = mapped && studio.mapOpen.value;

  return (
    <section class={open ? 'side-panel' : 'side-panel folded'} aria-label={t('sv.map.title')}>
      <header class="side-head">
        <ToolStrip docId={doc.id} active={doc.activeTab} vertical={!open} />
        {mapped && (
          <button
            type="button"
            class="map-fold"
            aria-expanded={open}
            aria-label={t(open ? 'studio.foldMap' : 'studio.unfoldMap')}
            title={t(open ? 'studio.foldMap' : 'studio.unfoldMap')}
            onClick={() => {
              sfx('click');
              studio.mapOpen.value = !open;
            }}
          >
            <span aria-hidden="true">{open ? '◀' : '▶'}</span>
          </button>
        )}
      </header>
      {open && (
        <div class="side-map">
          <MapPane doc={doc} />
          <MapActions doc={doc} />
        </div>
      )}
    </section>
  );
}
