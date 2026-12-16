/**
 * The arrangement of a stack of tiles: their order, which are folded away, and how much height each open one
 * takes. Pure, so the drag and the keyboard move go through the same rules and can be tested without a DOM.
 */
/** Tiles stacked one above the other, or side by side as columns. */
export type TileDirection = 'rows' | 'columns';

export interface TileLayout {
  /** Tile ids, top to bottom or left to right. */
  readonly order: readonly string[];
  readonly direction: TileDirection;
  /** Ids of tiles folded to their title bar. */
  readonly collapsed: readonly string[];
  /** Share of the free space per tile id. Missing means one share; only open tiles use it. */
  readonly sizes: Readonly<Record<string, number>>;
}

/** Smallest and largest share one tile may hold, so a drag can never squeeze a tile out of sight. */
export const MIN_SHARE = 0.15;

export const emptyLayout = (order: readonly string[]): TileLayout => ({
  order,
  direction: 'rows',
  collapsed: [],
  sizes: {},
});

/** Lays the tiles out as rows or as columns, keeping their order, their sizes and what is folded. */
export const setDirection = (layout: TileLayout, direction: TileDirection): TileLayout => ({
  ...layout,
  direction,
});

/**
 * A tile dragged to one edge of the stack: it goes to that end and the stack turns to meet it. Dragging a tile
 * to the left or the right puts the two side by side; dragging one to the top or the bottom stacks them again.
 */
export function dropAtEdge(
  layout: TileLayout,
  id: string,
  direction: TileDirection,
  side: 'start' | 'end',
): TileLayout {
  const moved = move(layout, id, side === 'start' ? 0 : layout.order.length - 1);
  return moved.direction === direction ? moved : setDirection(moved, direction);
}

/**
 * The stored layout with any tile the caller no longer renders dropped, and any new tile appended. A stored
 * layout therefore survives a view that gains or loses a tile.
 */
export function reconcile(layout: TileLayout, ids: readonly string[]): TileLayout {
  const known = new Set(ids);
  const kept = layout.order.filter((id) => known.has(id));
  const added = ids.filter((id) => !kept.includes(id));
  return {
    direction: layout.direction,
    order: [...kept, ...added],
    collapsed: layout.collapsed.filter((id) => known.has(id)),
    sizes: Object.fromEntries(Object.entries(layout.sizes).filter(([id]) => known.has(id))),
  };
}

/** `id` moved to `to`, clamped to the list. Moving a tile never changes its size or its folded state. */
export function move(layout: TileLayout, id: string, to: number): TileLayout {
  const from = layout.order.indexOf(id);
  if (from < 0) return layout;
  const target = Math.min(Math.max(to, 0), layout.order.length - 1);
  if (target === from) return layout;
  const order = [...layout.order];
  order.splice(from, 1);
  order.splice(target, 0, id);
  return { ...layout, order };
}

export const isCollapsed = (layout: TileLayout, id: string) => layout.collapsed.includes(id);

/** Folds a tile away, or opens it again. The last open tile cannot be folded: the stack would show nothing. */
export function toggleCollapse(layout: TileLayout, id: string): TileLayout {
  if (isCollapsed(layout, id)) return { ...layout, collapsed: layout.collapsed.filter((one) => one !== id) };
  const openCount = layout.order.filter((one) => !isCollapsed(layout, one)).length;
  if (openCount <= 1) return layout;
  return { ...layout, collapsed: [...layout.collapsed, id] };
}

export const shareOf = (layout: TileLayout, id: string) => layout.sizes[id] ?? 1;

/**
 * Hands `delta` shares from the tile before a divider to the one after it (negative goes the other way), with
 * both kept above `MIN_SHARE` of the pair's total. Only the two tiles the user is dragging between change.
 */
export function resize(layout: TileLayout, before: string, after: string, delta: number): TileLayout {
  const first = shareOf(layout, before);
  const second = shareOf(layout, after);
  const total = first + second;
  const next = Math.min(Math.max(first + delta, total * MIN_SHARE), total * (1 - MIN_SHARE));
  return { ...layout, sizes: { ...layout.sizes, [before]: next, [after]: total - next } };
}
