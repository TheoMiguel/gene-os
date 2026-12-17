import {
  emptyLayout,
  heightOf,
  isCollapsed,
  MIN_SHARE,
  MIN_TILE_PX,
  move,
  reconcile,
  resize,
  setRowHeight,
  shareOf,
  toggleCollapse,
} from './model';

const base = emptyLayout(['a', 'b', 'c']);

describe('tile arrangement', () => {
  it('moves a tile and clamps the target to the stack', () => {
    expect(move(base, 'c', 0).order).toEqual(['c', 'a', 'b']);
    expect(move(base, 'a', 9).order).toEqual(['b', 'c', 'a']);
    expect(move(base, 'a', 0)).toBe(base);
    expect(move(base, 'z', 0)).toBe(base);
  });

  it('folds a tile away, and lets the whole stack be folded to its title bars', () => {
    const one = toggleCollapse(base, 'a');
    expect(isCollapsed(one, 'a')).toBe(true);
    const two = toggleCollapse(one, 'b');
    expect(isCollapsed(two, 'b')).toBe(true);
    const all = toggleCollapse(two, 'c');
    expect(all.collapsed).toEqual(['a', 'b', 'c']);
    expect(isCollapsed(toggleCollapse(all, 'a'), 'a')).toBe(false);
  });

  it('hands height from one tile to its neighbour and keeps both visible', () => {
    const bigger = resize(base, 'a', 'b', 0.5);
    expect(shareOf(bigger, 'a')).toBeCloseTo(1.5, 9);
    expect(shareOf(bigger, 'b')).toBeCloseTo(0.5, 9);
    expect(shareOf(bigger, 'c')).toBe(1);
    const squeezed = resize(base, 'a', 'b', -10);
    expect(shareOf(squeezed, 'a')).toBeCloseTo(2 * MIN_SHARE, 9);
    expect(shareOf(squeezed, 'a') + shareOf(squeezed, 'b')).toBeCloseTo(2, 9);
  });

  it('shortens a row but never pads it out past its contents', () => {
    const shorter = setRowHeight(base, 'a', 200, 400);
    expect(heightOf(shorter, 'a')).toBe(200);
    // Dragged back down to the height of its contents, the row follows them again.
    expect(heightOf(setRowHeight(shorter, 'a', 400, 400), 'a')).toBeNull();
    expect(heightOf(setRowHeight(shorter, 'a', 900, 400), 'a')).toBeNull();
    // The floor is MIN_TILE_PX, unless the row's own contents are shorter than that.
    expect(heightOf(setRowHeight(base, 'a', 10, 400), 'a')).toBe(MIN_TILE_PX);
    // Contents shorter than that floor: the row simply keeps its contents and stores no height.
    expect(heightOf(setRowHeight(base, 'a', 10, 60), 'a')).toBeNull();
  });

  it('drops tiles a view no longer renders and appends new ones', () => {
    const stored = toggleCollapse(move(base, 'c', 0), 'a');
    const next = reconcile(stored, ['a', 'c', 'd']);
    expect(next.order).toEqual(['c', 'a', 'd']);
    expect(next.collapsed).toEqual(['a']);
    expect(reconcile({ ...base, sizes: { a: 2, b: 3 } }, ['a']).sizes).toEqual({ a: 2 });
    expect(reconcile({ ...base, heights: { a: 200, b: 300 } }, ['a']).heights).toEqual({ a: 200 });
  });
});
