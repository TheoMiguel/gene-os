import { useMemo } from 'preact/hooks';
import { useAnalysis } from '../../state/analysis';
import type { SeqDocument } from '../../state/documents';
import { viewOf } from '../../state/view';
import { selectMapSites } from '../views/sequence/mapModel';
import { PlasmidMap } from '../views/sequence/PlasmidMap';
import { prefsOf } from '../views/sequence/state';
import { AUTO_SCAN_LIMIT } from './limits';

const NO_SITES = { sites: [], hidden: 0 } as const;

/** The map with its cut sites. Mounted only for a record small enough to scan without being asked. */
function ScannedMap({ doc }: { readonly doc: SeqDocument }) {
  const prefs = prefsOf(doc.id);
  const analysis = useAnalysis(doc, 'restriction', {});
  const scan = analysis.status === 'ready' ? analysis.value : null;
  const display = prefs.siteDisplay.value;
  const picked = prefs.picked.value;
  const sites = useMemo(
    () => (scan ? selectMapSites(scan, display, picked) : NO_SITES),
    [scan, display, picked],
  );
  const recognition = useMemo(
    () => new Map((scan?.sites ?? []).map(({ enzyme }) => [enzyme.name, enzyme.site])),
    [scan],
  );
  return (
    <PlasmidMap
      record={doc.record}
      view={viewOf(doc.id)}
      prefs={prefs}
      sites={sites}
      recognition={recognition}
    />
  );
}

/**
 * The map of the open sequence. It sits on the left of the canvas whatever tool is in use, because it is the
 * picture of the molecule every tool talks about: a click on it selects, and every tool reads that selection.
 */
export function MapPane({ doc }: { readonly doc: SeqDocument }) {
  if (doc.record.seq.length > AUTO_SCAN_LIMIT) {
    return (
      <PlasmidMap
        record={doc.record}
        view={viewOf(doc.id)}
        prefs={prefsOf(doc.id)}
        sites={NO_SITES}
        recognition={new Map()}
      />
    );
  }
  return <ScannedMap doc={doc} />;
}

/** A map is a picture of a molecule, so a protein record has none. */
export const hasMap = (doc: SeqDocument) => doc.record.alphabet !== 'protein';
