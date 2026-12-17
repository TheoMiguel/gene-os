import { OVERLAY_KINDS, type OverlayKind, type ViewState } from '../../../state/view';
import { t } from '../../i18n';
import { OVERLAY_COLORS } from '../../viz/colors';

const OVERLAY_KEYS = {
  feature: 'sv.seq.showFeatures',
  restriction: 'sv.seq.showSites',
  search: 'sv.seq.showHits',
  primer: 'sv.seq.showPrimers',
} as const;

/**
 * What the views paint over the sequence, switched where the picture is: the chips live on the map, since the
 * map and the text share one set of overlays and the map is what the user is looking at.
 */
export function LayerChips({ view, protein }: { readonly view: ViewState; readonly protein?: boolean }) {
  const enabled = view.overlays.value;
  return (
    <fieldset class="highlights">
      <legend class="field-label">{t('sv.seq.layers')}</legend>
      {OVERLAY_KINDS.filter((kind) => !protein || kind === 'search').map((kind: OverlayKind) => (
        <button
          key={kind}
          type="button"
          class={enabled[kind] ? 'highlight-chip on' : 'highlight-chip'}
          aria-pressed={enabled[kind]}
          onClick={() => {
            view.overlays.value = { ...enabled, [kind]: !enabled[kind] };
          }}
        >
          <span class="highlight-dot" style={{ background: OVERLAY_COLORS[kind] }} aria-hidden="true" />
          {t(OVERLAY_KEYS[kind])}
        </button>
      ))}
    </fieldset>
  );
}
