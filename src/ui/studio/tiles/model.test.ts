import {
  clearRowHeight,
  dragRowDivider,
  emptyLayout,
  heightOf,
  idsOf,
  isCollapsed,
  MIN_SHARE,
  MIN_TILE_PX,
  moveTile,
  placeOf,
  reconcile,
  resizeColumns,
  shareOf,
  toggleCollapse,
} from './model';

const base = emptyLayout(['a', 'b', 'c']);
const side = emptyLayout(['a', 'b', 'c'], 'columns');

describe('window arrangement', () => {
  it('opens one window per row, or all of them on one row', () => {
    expect(base.rows).toEqual([['a'], ['b'], ['c']]);
    expect(side.rows).toEqual([['a', 'b', 'c']]);
    expect(idsOf(side)).toEqual(['a', 'b', 'c']);
    expect(placeOf(side, 'b')).toEqual({ row: 0, index: 1 });
    expect(placeOf(base, 'nothing')).toBeNull();
  });

  it('opens in the arrangement a view names, dropping what it no longer renders', () => {
    const named = emptyLayout(['a', 'b', 'c'], [['a', 'b'], ['c']]);
    expect(named.rows).toEqual([['a', 'b'], ['c']]);
    // A window the view has stopped rendering falls out, and one the arrangement forgot joins at the end.
    expect(emptyLayout(['a', 'c', 'd'], [['a', 'b'], ['c']]).rows).toEqual([['a'], ['c'], ['d']]);
  });

  it('moves a window beside another, and out onto a row of its own', () => {
    const beside = moveTile(base, 'c', { row: 0, index: 1 });
    expect(beside.rows).toEqual([['a', 'c'], ['b']]);
    // Out again: a row made at that place, where the window spans the width.
    const out = moveTile(beside, 'c', { row: 2, index: 0, newRow: true });
    expect(out.rows).toEqual([['a'], ['b'], ['c']]);
    // The row a window leaves disappears with it rather than staying behind as a gap.
    expect(moveTile(base, 'a', { row: 2, index: 0 }).rows).toEqual([['b'], ['a', 'c']]);
    expect(moveTile(base, 'nothing', { row: 0, index: 0 })).toBe(base);
  });

  it('shares a row evenly when a window joins it', () => {
    const sized = resizeColumns(side, 'a', 'b', 0.4);
    expect(shareOf(sized, 'a')).toBeCloseTo(1.4, 9);
    const moved = moveTile(sized, 'a', { row: 1, index: 0, newRow: true });
    expect(shareOf(moved, 'a')).toBe(1);
  });

  it('hands a row back to the height of its contents when its windows change', () => {
    const tall = dragRowDivider(base, ['a'], ['b'], 400, 300, -150, 800);
    expect(heightOf(tall, 'a')).toBe(250);
    expect(heightOf(tall, 'b')).toBe(450);
    // A window shortened while it stood above another opens up again when it is brought beside it, and the
    // row it leaves goes back to its contents too.
    const beside = moveTile(tall, 'a', { row: 1, index: 0 });
    expect(heightOf(beside, 'a')).toBeNull();
    expect(heightOf(beside, 'b')).toBeNull();
    // A row the move does not touch keeps the height it was given.
    const three = dragRowDivider(base, ['b'], ['c'], 300, 300, 60, 800);
    const moved = moveTile(three, 'a', { row: 3, index: 0, newRow: true });
    expect(heightOf(moved, 'b')).toBe(360);
    expect(heightOf(moved, 'c')).toBe(240);
  });

  it('folds a window away, and lets every window be folded at once', () => {
    const one = toggleCollapse(base, 'a');
    expect(isCollapsed(one, 'a')).toBe(true);
    const all = toggleCollapse(toggleCollapse(one, 'b'), 'c');
    expect(all.collapsed).toEqual(['a', 'b', 'c']);
    expect(isCollapsed(toggleCollapse(all, 'a'), 'a')).toBe(false);
  });

  it('divides a row between two windows and keeps both visible', () => {
    const bigger = resizeColumns(side, 'a', 'b', 0.5);
    expect(shareOf(bigger, 'a')).toBeCloseTo(1.5, 9);
    expect(shareOf(bigger, 'b')).toBeCloseTo(0.5, 9);
    expect(shareOf(bigger, 'c')).toBe(1);
    const squeezed = resizeColumns(side, 'a', 'b', -10);
    expect(shareOf(squeezed, 'a')).toBeCloseTo(2 * MIN_SHARE, 9);
    expect(shareOf(squeezed, 'a') + shareOf(squeezed, 'b')).toBeCloseTo(2, 9);
  });

  it('moves the line between two rows, and leaves the rest of the stack where it is', () => {
    // The pair keeps its total while the lower row has height to give: 400 + 300 either way.
    const grown = dragRowDivider(base, ['a'], ['b'], 400, 300, 120, 2000);
    expect(heightOf(grown, 'a')).toBe(520);
    expect(heightOf(grown, 'b')).toBe(180);
    expect(heightOf(grown, 'c')).toBeNull();
    // Once the lower row is at its floor, the upper one keeps growing and the page grows with it.
    const past = dragRowDivider(base, ['a'], ['b'], 400, 300, 400, 2000);
    expect(heightOf(past, 'a')).toBe(800);
    expect(heightOf(past, 'b')).toBe(MIN_TILE_PX);
    // A row shorter than the floor to begin with is never inflated to it.
    expect(heightOf(dragRowDivider(base, ['a'], ['b'], 400, 60, 400, 2000), 'b')).toBe(60);
    // Every window of a row carries the row's height, since a row is one band across the page.
    const wide = dragRowDivider(side, ['a', 'b', 'c'], [], 300, 0, 50, 2000);
    expect([heightOf(wide, 'a'), heightOf(wide, 'b'), heightOf(wide, 'c')]).toEqual([350, 350, 350]);
    // Handed back, the row follows its contents again.
    expect(heightOf(clearRowHeight(grown, ['a']), 'a')).toBeNull();
    expect(clearRowHeight(base, ['a'])).toBe(base);
  });

  it('drops windows a view no longer renders and adds new ones as their own row', () => {
    const stored = toggleCollapse(moveTile(base, 'c', { row: 0, index: 0 }), 'a');
    const next = reconcile(stored, ['a', 'c', 'd']);
    expect(next.rows).toEqual([['c', 'a'], ['d']]);
    expect(next.collapsed).toEqual(['a']);
    expect(reconcile({ ...side, sizes: { a: 2, b: 3 } }, ['a']).sizes).toEqual({ a: 2 });
    expect(reconcile({ ...side, heights: { a: 200, b: 300 } }, ['a']).heights).toEqual({ a: 200 });
  });
});
