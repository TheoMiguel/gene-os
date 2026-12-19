/**
 * The arrangement of a tool's windows: which row each one is on, how the windows of a row divide its width,
 * how tall each row is, and which windows are folded to their title bar. Pure, so a drag, a keyboard move and
 * a test all go through the same rules.
 *
 * A layout is rows of windows. One window alone on a row spans the whole width; several on a row stand side
 * by side. That is the whole geometry: anything the user can build — a wide window over two narrow ones, or
 * three columns with a full-width table under them — is a list of rows.
 */

/** Where a dragged window is to land: in a row, at an index, or on a new row made at that place. */
export interface TileDrop {
  readonly row: number;
  readonly index: number;
  readonly newRow?: boolean;
}

export interface TileLayout {
  /** Rows of window ids, top to bottom; within a row, left to right. No row is ever empty. */
  readonly rows: readonly (readonly string[])[];
  /** Ids of windows folded to their title bar. */
  readonly collapsed: readonly string[];
  /** Share of its row's width per window id. Missing means one share, so a row divides evenly. */
  readonly sizes: Readonly<Record<string, number>>;
  /**
   * Height in CSS pixels per window id, for the row it is on: every window of a row carries the same height,
   * since a row is one band across the page. Missing means the row is as tall as what is in it.
   */
  readonly heights: Readonly<Record<string, number>>;
}

/** Smallest and largest share one window may hold of its row, so a drag can never squeeze one out of sight. */
export const MIN_SHARE = 0.15;

/** Smallest height a dragged row may be left at, so a window is always more than its title bar. */
export const MIN_TILE_PX = 120;

/** How a view opens: one window per row, or all of them side by side on a single row. */
export type TileDirection = 'rows' | 'columns';

/**
 * How a view opens before the user has moved anything: one window per row, all of them side by side, or an
 * arrangement the view names itself, such as two side by side with a third across the width below them.
 * Whatever is given, the layout is reconciled against the windows the view actually renders.
 */
export const emptyLayout = (
  ids: readonly string[],
  direction: TileDirection | readonly (readonly string[])[] = 'rows',
): TileLayout => ({
  rows: Array.isArray(direction)
    ? reconcile(
        { rows: direction as readonly (readonly string[])[], collapsed: [], sizes: {}, heights: {} },
        ids,
      ).rows
    : direction === 'columns' && ids.length > 0
      ? [[...ids]]
      : ids.map((id) => [id]),
  collapsed: [],
  sizes: {},
  heights: {},
});

/** Every window of the layout, in reading order. */
export const idsOf = (layout: TileLayout): readonly string[] => layout.rows.flat();

/** Where a window is: its row and its place in that row, or null when the layout does not hold it. */
export function placeOf(layout: TileLayout, id: string): { row: number; index: number } | null {
  for (let row = 0; row < layout.rows.length; row++) {
    const index = (layout.rows[row] as readonly string[]).indexOf(id);
    if (index >= 0) return { row, index };
  }
  return null;
}

const withoutEmpty = (rows: readonly (readonly string[])[]) => rows.filter((row) => row.length > 0);

/**
 * The stored layout with any window the view no longer renders dropped, and any new one added as a row of its
 * own at the end. A stored arrangement therefore survives a view that gains or loses a window.
 */
export function reconcile(layout: TileLayout, ids: readonly string[]): TileLayout {
  const known = new Set(ids);
  const kept = withoutEmpty(layout.rows.map((row) => row.filter((id) => known.has(id))));
  const present = new Set(kept.flat());
  const added = ids.filter((id) => !present.has(id)).map((id) => [id]);
  const keep = <T>(record: Readonly<Record<string, T>>) =>
    Object.fromEntries(Object.entries(record).filter(([id]) => known.has(id)));
  return {
    rows: [...kept, ...added],
    collapsed: layout.collapsed.filter((id) => known.has(id)),
    sizes: keep(layout.sizes),
    heights: keep(layout.heights),
  };
}

/**
 * A window moved to a place: into a row beside its neighbours, or onto a row of its own made at that place,
 * where it spans the width. Moving a window never changes what is folded; a window that leaves a row alone
 * takes that row with it, and the sizes of the row it joins are left for the view to divide evenly.
 */
export function moveTile(layout: TileLayout, id: string, to: TileDrop): TileLayout {
  const from = placeOf(layout, id);
  if (!from) return layout;
  const rows = layout.rows.map((row) => [...row]);
  const source = rows[from.row] as string[];
  source.splice(from.index, 1);
  // The window that moves, and whatever is left of the row it came from, all go back to an even share: a
  // window keeping the share of a row it has left would be a sliver or a hog of the row it lands on, and the
  // row it left would be short of a column's worth of width.
  const sizes = { ...layout.sizes };
  delete sizes[id];
  for (const other of source) delete sizes[other];
  // A height belongs to the arrangement it was dragged in, not to the window. Every row the move touches is
  // handed back to the height of its contents, so a window shortened while it stood above another opens up
  // again when it is brought beside it, as far as it has the contents to fill.
  const heights = { ...layout.heights };
  delete heights[id];
  for (const other of source) delete heights[other];

  if (to.newRow) {
    const at = Math.min(Math.max(to.row, 0), rows.length);
    rows.splice(at, 0, [id]);
    return { ...layout, rows: withoutEmpty(rows), sizes, heights };
  }

  const target = rows[Math.min(Math.max(to.row, 0), rows.length - 1)];
  if (!target) return layout;
  const index = Math.min(Math.max(to.index, 0), target.length);
  target.splice(index, 0, id);
  for (const one of target) delete heights[one];
  return { ...layout, rows: withoutEmpty(rows), sizes, heights };
}

export const isCollapsed = (layout: TileLayout, id: string) => layout.collapsed.includes(id);

/**
 * Folds a window away, or opens it again. Every window may be folded at once: the user is then left with the
 * title bars, which is a way of putting a whole tool aside without leaving it.
 */
export function toggleCollapse(layout: TileLayout, id: string): TileLayout {
  if (isCollapsed(layout, id)) return { ...layout, collapsed: layout.collapsed.filter((one) => one !== id) };
  return { ...layout, collapsed: [...layout.collapsed, id] };
}

export const shareOf = (layout: TileLayout, id: string) => layout.sizes[id] ?? 1;

/** The height a row was dragged to, or nothing while it still takes the height of its contents. */
export const heightOf = (layout: TileLayout, id: string): number | null => layout.heights[id] ?? null;

/**
 * Hands `delta` shares from the window before a line to the one after it (negative goes the other way), with
 * both kept above `MIN_SHARE` of the pair's total. Only the two the user is dragging between change, so the
 * row always fills its width.
 */
export function resizeColumns(layout: TileLayout, before: string, after: string, delta: number): TileLayout {
  const first = shareOf(layout, before);
  const second = shareOf(layout, after);
  const total = first + second;
  const next = Math.min(Math.max(first + delta, total * MIN_SHARE), total * (1 - MIN_SHARE));
  return { ...layout, sizes: { ...layout.sizes, [before]: next, [after]: total - next } };
}

/**
 * The line between two rows dragged by `delta`. The pair keeps the room it had between them while the lower
 * row still has height to give, so nothing below the pair moves under the user's hand; once the lower row is
 * at its floor the upper one keeps growing and the page grows with it. A row shorter than `MIN_TILE_PX` to
 * begin with is never inflated to it: its own height is its floor.
 */
export function dragRowDivider(
  layout: TileLayout,
  above: readonly string[],
  below: readonly string[],
  startAbove: number,
  startBelow: number,
  delta: number,
  ceiling: number,
): TileLayout {
  const floorAbove = Math.min(MIN_TILE_PX, startAbove);
  const floorBelow = Math.min(MIN_TILE_PX, startBelow);
  const first = Math.min(Math.max(startAbove + delta, floorAbove), Math.max(ceiling, floorAbove));
  const second = Math.max(startAbove + startBelow - first, floorBelow);
  const heights = { ...layout.heights };
  for (const id of above) heights[id] = first;
  for (const id of below) heights[id] = second;
  return { ...layout, heights };
}

/** A row handed back to the height of its contents, as it opened. */
export function clearRowHeight(layout: TileLayout, ids: readonly string[]): TileLayout {
  const heights = { ...layout.heights };
  let changed = false;
  for (const id of ids) {
    if (heights[id] === undefined) continue;
    delete heights[id];
    changed = true;
  }
  return changed ? { ...layout, heights } : layout;
}
