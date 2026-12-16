import { signal } from '@preact/signals';
import { perDocument } from '../../state/perDocument';
import { emptyLayout, type TileLayout } from './tiles/model';

/** The map column's share of the canvas before the user drags the bar beside it. */
export const MAP_SHARE = 0.38;

/** The tiles of the Sequence tool, in the order they first appear. */
export const SEQUENCE_TILES = ['sequence', 'sites'] as const;

/** How the workspace frame is arranged for one document: the map column and each tool's tiles. */
export const studioStateOf = perDocument(() => ({
  mapShare: signal(MAP_SHARE),
  /** False folds the map column away and gives the tool the whole canvas. */
  mapOpen: signal(true),
  /** False folds the few lines of sequence under the map. */
  readerOpen: signal(true),
  sequenceTiles: signal<TileLayout>(emptyLayout([...SEQUENCE_TILES])),
}));
