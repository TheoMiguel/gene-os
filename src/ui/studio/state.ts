import { type Signal, signal } from '@preact/signals';
import { perDocument } from '../../state/perDocument';
import { emptyLayout, type TileDirection, type TileLayout } from './tiles/model';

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
  /** One layout per tool, made the first time that tool draws its tiles. */
  toolTiles: new Map<string, Signal<TileLayout>>(),
}));

/**
 * The tile layout of one tool of one document. Every tool arranges its panes the same way, so the stack is
 * kept here rather than in each view, and survives switching tools and coming back.
 */
export function toolTilesOf(
  docId: string,
  tool: string,
  ids: readonly string[],
  direction: TileDirection | readonly (readonly string[])[] = 'rows',
): Signal<TileLayout> {
  const { toolTiles } = studioStateOf(docId);
  let layout = toolTiles.get(tool);
  if (!layout) {
    layout = signal<TileLayout>(emptyLayout([...ids], direction));
    toolTiles.set(tool, layout);
  }
  return layout;
}
