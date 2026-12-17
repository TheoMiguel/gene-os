import { useMemo } from 'preact/hooks';
import { useAnalysis } from '../../state/analysis';
import type { SeqDocument } from '../../state/documents';
import { t } from '../i18n';
import { studioStateOf } from '../studio/state';
import { type TileSpec, Tiles } from '../studio/tiles/Tiles';
import { useElementSize } from '../viz/useContainerSize';
import { selectMapSites } from './sequence/mapModel';
import { RestrictionPane } from './sequence/RestrictionPane';
import { SequencePane } from './sequence/SequencePane';
import { prefsOf } from './sequence/state';
import './sequence/sequence.css';

/** From this height the list shows its filters open; below it they start folded so the table keeps its rows. */
export const ROOMY_HEIGHT = 700;

/**
 * The sequence view: the sequence text and the restriction list as tiles the user arranges, sharing one
 * selection with the map that the workspace keeps beside them. Each tile can be given more height, folded to
 * its title bar or moved, so nothing is hidden behind a switch.
 */
export function Panel({ doc }: { readonly doc: SeqDocument }) {
  const prefs = prefsOf(doc.id);
  const root = useElementSize();
  const analysis = useAnalysis(doc, 'restriction', {});
  const scan = analysis.status === 'ready' ? analysis.value : null;
  const display = prefs.siteDisplay.value;
  const picked = prefs.picked.value;
  const chosen = useMemo(
    () => (scan ? selectMapSites(scan, display, picked) : { sites: [], hidden: 0 }),
    [scan, display, picked],
  );
  const shown = useMemo(() => new Set(chosen.sites.map((site) => site.enzyme)), [chosen]);

  const tiles: TileSpec[] = [
    {
      id: 'sequence',
      title: t('sv.seq.title'),
      children: <SequencePane doc={doc} scan={scan} shown={shown} />,
    },
    {
      id: 'sites',
      title: t('sv.sites.title'),
      children: <RestrictionPane doc={doc} analysis={analysis} roomy={root.height >= ROOMY_HEIGHT} />,
    },
  ];

  const layout = studioStateOf(doc.id).sequenceTiles;

  return (
    <div class="seq-view" ref={root.ref}>
      <Tiles layout={layout} tiles={tiles} label={t('sv.tilesLabel')} fixedOrder />
    </div>
  );
}
