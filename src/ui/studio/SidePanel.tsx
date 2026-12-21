import { NUCLEOTIDE_TABS, type SeqDocument, shownTab, tabAvailable } from '../../state/documents';
import { sfx } from '../actions';
import { t } from '../i18n';
import { MapActions } from './MapActions';
import { CORNER_TOOLS, MapCorner } from './MapCorner';
import { hasMap, MapPane } from './MapPane';
import { MapReader } from './MapReader';
import { studioStateOf } from './state';
import { ToolStrip } from './ToolStrip';

/** Two strands crossing, with their base pairs: the map of the molecule, as a glyph. */
function DnaIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="dna-icon">
      <path
        d="M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9s8 3 8 9M9.2 7h5.6M8.6 17h6.8"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
      />
    </svg>
  );
}

/**
 * The left column of the canvas: the tools across the top of the map, the map itself, and the shortcuts that
 * appear on it while a region is selected. Folding the map leaves the tools, now a column of icons, so the
 * tool page can have the whole canvas without the tools going anywhere.
 */
export function SidePanel({ doc }: { readonly doc: SeqDocument }) {
  const studio = studioStateOf(doc.id);
  const mapped = hasMap(doc);
  const open = mapped && studio.mapOpen.value;

  const fold = mapped && (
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
      {open ? <span aria-hidden="true">◀</span> : <DnaIcon />}
    </button>
  );

  // Folded, the button that brings the map back leads the column of icons, because it is the way out of a
  // state the user can otherwise only leave by guessing.
  return (
    <section class={open ? 'side-panel' : 'side-panel folded'} aria-label={t('sv.map.title')}>
      <header class="side-head">
        {!open && fold}
        <ToolStrip
          docId={doc.id}
          active={shownTab(doc)}
          unavailable={NUCLEOTIDE_TABS.filter((tool) => !tabAvailable(doc.record, tool))}
          vertical={!open}
          {...(open ? { omit: CORNER_TOOLS } : {})}
        />
        {open && fold}
      </header>
      {open && (
        <div class="side-map">
          <MapPane doc={doc} />
          <MapCorner doc={doc} />
          <MapActions doc={doc} />
        </div>
      )}
      {open && <MapReader doc={doc} />}
    </section>
  );
}
