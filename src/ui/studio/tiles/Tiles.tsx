import type { Signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { sfx } from '../../actions';
import { t } from '../../i18n';
import {
  clearRowHeight,
  dragRowDivider,
  heightOf,
  isCollapsed,
  moveTile,
  placeOf,
  reconcile,
  resizeColumns,
  shareOf,
  type TileDrop,
  type TileLayout,
  toggleCollapse,
} from './model';
import './tiles.css';

export interface TileSpec {
  readonly id: string;
  readonly title: string;
  /** Controls shown in the title bar, to the left of the fold and move buttons. */
  readonly actions?: ComponentChildren;
  readonly children: ComponentChildren;
}

export interface TilesProps {
  readonly layout: Signal<TileLayout>;
  readonly tiles: readonly TileSpec[];
  /** Accessible name of the stack. */
  readonly label: string;
}

/** How near a row's top or bottom edge the pointer must come to make a row of its own there. */
const NEW_ROW_BAND_PX = 26;

/**
 * That band, for a row of this height. A short row would otherwise be nothing but its two edges, leaving the
 * user no way to drop a window beside the one already on it; a third of the row is always left in the middle.
 */
const bandOf = (height: number) => Math.min(NEW_ROW_BAND_PX, height / 3);

/** How far the pointer must pass a neighbour's middle before two windows swap, so a swap never flutters. */
const SWAP_SLACK_PX = 10;

/** The tallest a row may be dragged: what the screen can show, whatever its contents measure. */
const screenCap = () => Math.round(window.innerHeight * 0.84);

/** However little room is left on screen, a row of windows may still open this tall. */
const MIN_CAP_PX = 320;

/**
 * How a window takes its room: its share of its row's width, and the height a drag has given its row. That
 * height is a ceiling rather than a fixed size, so a window with little in it stops at its contents even on a
 * row the user has dragged tall, and a window beside it with a long table takes the room instead. Until a row
 * is dragged its ceiling is the one in the stylesheet.
 */
function tileStyle(layout: TileLayout, id: string, folded: boolean) {
  const height = heightOf(layout, id);
  const width = { flexGrow: shareOf(layout, id), flexShrink: 1, flexBasis: '0%' };
  if (folded || height === null) return width;
  return { ...width, maxHeight: `${Math.round(height)}px` };
}

/**
 * The windows of a tool, in rows the user arranges: drag a title bar to move a window beside another or onto
 * a row of its own, where it spans the width; drag the line between two rows for height, or between two
 * windows of a row for width; fold one to its title bar. Everything the tool shows stays on screen, and the
 * user decides what is big.
 */
export function Tiles({ layout, tiles, label }: TilesProps) {
  const current = reconcile(
    layout.value,
    tiles.map((tile) => tile.id),
  );
  const byId = new Map(tiles.map((tile) => [tile.id, tile]));
  const stack = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);
  const live = useRef<'move' | 'resize' | null>(null);
  const seen = useRef(new Map<string, { x: number; y: number }>());

  const set = (next: TileLayout) => {
    layout.value = next;
  };

  /**
   * Windows slide to where they have moved rather than jumping: every render notes where each one was, and
   * one that has moved since is animated from there back to none. The window under the pointer is left
   * alone, and a resize is left alone altogether, since everything under the line moves with every frame of
   * it and animating that would set the whole page sliding while the user is still holding on.
   */
  /**
   * How tall each row of windows the user has not sized may grow. A row is given the room left on screen
   * below it, so a window with a long list in it runs to the bottom of its side rather than stopping at some
   * figure of its own, and the rows under it keep a workable height of their own. A row that holds little is
   * unaffected: it is only ever as tall as what is in it, and it passes the rest of the room down.
   */
  const applyCaps = () => {
    const container = stack.current;
    if (!container) return;
    let left = window.innerHeight - container.getBoundingClientRect().top - 12;
    for (const row of container.querySelectorAll<HTMLElement>('.tile-row')) {
      const cap = Math.max(MIN_CAP_PX, Math.round(left));
      row.style.setProperty('--tile-cap', `${cap}px`);
      let wanted = 0;
      for (const tile of row.querySelectorAll<HTMLElement>('.tile')) {
        const head = tile.querySelector<HTMLElement>('.tile-head')?.offsetHeight ?? 0;
        const body = tile.querySelector<HTMLElement>('.tile-body')?.scrollHeight ?? 0;
        wanted = Math.max(wanted, head + body + 2);
      }
      left -= Math.min(wanted, cap) + 8;
    }
  };

  useLayoutEffect(() => {
    applyCaps();
    window.addEventListener('resize', applyCaps);
    return () => window.removeEventListener('resize', applyCaps);
  }, []);

  useLayoutEffect(() => {
    const container = stack.current;
    if (!container) return;
    applyCaps();
    const quiet = live.current === 'resize';
    const now = new Map<string, { x: number; y: number }>();
    for (const node of container.querySelectorAll<HTMLElement>('.tile')) {
      const id = node.dataset.tile;
      if (!id) continue;
      const box = node.getBoundingClientRect();
      now.set(id, { x: box.x, y: box.y });
      const before = seen.current.get(id);
      if (!before || quiet || id === dragging) continue;
      const dx = before.x - box.x;
      const dy = before.y - box.y;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
      node.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 170,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
      });
    }
    seen.current = now;
  });

  /** Where the pointer is pointing: a place in a row, or a new row above or below one. */
  const dropAt = (clientX: number, clientY: number, id: string): TileDrop | null => {
    const container = stack.current;
    if (!container) return null;
    const rows = [...container.querySelectorAll<HTMLElement>('.tile-row')];
    if (rows.length === 0) return null;

    let index = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return clientY >= box.top && clientY <= box.bottom;
    });
    if (index < 0) {
      const first = (rows[0] as HTMLElement).getBoundingClientRect();
      index = clientY < first.top ? 0 : rows.length - 1;
    }
    const row = rows[index] as HTMLElement;
    const box = row.getBoundingClientRect();
    const alone = row.querySelectorAll('.tile').length === 1;
    const band = bandOf(box.height);
    const here = alone && row.querySelector(`[data-tile="${id}"]`);

    // Near the top or bottom edge of a row the window becomes a row of its own, which is how a window is
    // given the whole width. A window that is already alone on its row is left where it is.
    if (clientY < box.top + band && !here) return { row: index, index: 0, newRow: true };
    if (clientY > box.bottom - band && !here) return { row: index + 1, index: 0, newRow: true };

    const others = [...row.querySelectorAll<HTMLElement>('.tile')].filter((node) => node.dataset.tile !== id);
    let place = others.length;
    for (let i = 0; i < others.length; i++) {
      const other = (others[i] as HTMLElement).getBoundingClientRect();
      if (clientX < other.left + other.width / 2 - SWAP_SLACK_PX) {
        place = i;
        break;
      }
    }
    return { row: index, index: place };
  };

  /**
   * Drags a title bar. The window follows the pointer into the row it is over, or onto a row of its own when
   * the pointer is at the edge between two rows. The window being dragged is left out of the comparison, so
   * a move it has just made cannot immediately undo itself.
   */
  const startMove = (event: PointerEvent, id: string) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    setDragging(id);
    live.current = 'move';
    const onMove = (next: PointerEvent) => {
      const begin = layout.peek();
      const to = dropAt(next.clientX, next.clientY, id);
      if (!to) return;
      const from = placeOf(begin, id);
      const alone = from && (begin.rows[from.row] as readonly string[]).length === 1;
      if (
        from &&
        !to.newRow &&
        from.row === to.row &&
        (to.index === from.index || to.index === from.index + 1)
      ) {
        return;
      }
      if (to.newRow && alone && from && (to.row === from.row || to.row === from.row + 1)) return;
      set(moveTile(begin, id, to));
    };
    const stop = () => {
      setDragging(null);
      live.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /** Drags the line between two windows of a row: the pixels become shares of the row's width. */
  const startColumnResize = (event: PointerEvent, before: string, after: string) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    const bar = event.currentTarget as HTMLElement;
    const from = event.clientX;
    const begin = layout.peek();
    const row = bar.closest('.tile-row');
    const free = row?.getBoundingClientRect().width || 1;
    const shares = [before, after].reduce((sum, id) => sum + shareOf(begin, id), 0);
    live.current = 'resize';
    setResizing(true);
    const onMove = (next: PointerEvent) => {
      set(resizeColumns(begin, before, after, ((next.clientX - from) / free) * shares));
    };
    const stop = () => {
      live.current = null;
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /**
   * Drags the line between two rows. The pair keeps the room it had between them while the lower row has
   * height to give, so nothing below moves; the ceiling is the screen rather than the contents, since a pane
   * that fills its window reports only the room it was given.
   */
  const startRowResize = (event: PointerEvent, above: readonly string[], below: readonly string[]) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    const from = event.clientY;
    const begin = layout.peek();
    const rowHeight = (ids: readonly string[]) =>
      Math.max(
        ...ids.map(
          (id) =>
            container.querySelector<HTMLElement>(`.tile[data-tile="${id}"]`)?.getBoundingClientRect()
              .height ?? 0,
        ),
      );
    const startAbove = rowHeight(above);
    const startBelow = rowHeight(below);
    live.current = 'resize';
    setResizing(true);
    const onMove = (next: PointerEvent) => {
      set(dragRowDivider(begin, above, below, startAbove, startBelow, next.clientY - from, screenCap()));
    };
    const stop = () => {
      live.current = null;
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /** Arrow keys move a window within its row; up and down move it to the row above or below. */
  const onHandleKey = (event: KeyboardEvent, id: string) => {
    const begin = layout.peek();
    const at = placeOf(begin, id);
    if (!at) return;
    const row = begin.rows[at.row] as readonly string[];
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      const index = at.index + step;
      if (index < 0 || index > row.length - 1) return;
      event.preventDefault();
      set(moveTile(begin, id, { row: at.row, index: index + (step > 0 ? 1 : 0) }));
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const step = event.key === 'ArrowUp' ? -1 : 1;
    const alone = row.length === 1;
    const target = at.row + step;
    if (alone && (target < 0 || target >= begin.rows.length)) return;
    if (!alone) {
      // A window beside others steps out onto a row of its own, above or below the one it was on.
      set(moveTile(begin, id, { row: step < 0 ? at.row : at.row + 1, index: 0, newRow: true }));
      return;
    }
    const into = begin.rows[target] as readonly string[] | undefined;
    if (!into) return;
    set(moveTile(begin, id, { row: target, index: step < 0 ? into.length : 0 }));
  };

  return (
    <section
      class={`tile-stack${resizing ? ' live' : ''}`}
      ref={stack}
      aria-label={label}
      data-rows={current.rows.length}
    >
      {current.rows.map((row, rowIndex) => {
        const previous = current.rows[rowIndex - 1];
        const divider =
          rowIndex > 0 && previous ? (
            <div
              key={`row-divider-${rowIndex}`}
              class="tile-row-divider"
              title={t('tiles.resize')}
              aria-hidden="true"
              onPointerDown={(event) => startRowResize(event as PointerEvent, previous, row)}
              onDblClick={() => set(clearRowHeight(layout.peek(), [...previous, ...row]))}
            />
          ) : null;
        return [
          divider,
          <div key={`row-${rowIndex}`} class="tile-row">
            {row.map((id, index) => {
              const tile = byId.get(id);
              if (!tile) return null;
              const folded = isCollapsed(current, id);
              const before = row[index - 1];
              return [
                index > 0 && before ? (
                  <div
                    key={`col-divider-${id}`}
                    class="tile-col-divider"
                    title={t('tiles.resizeWidth')}
                    aria-hidden="true"
                    onPointerDown={(event) => startColumnResize(event as PointerEvent, before, id)}
                  />
                ) : null,
                <section
                  key={id}
                  data-tile={id}
                  class={`tile${folded ? ' folded' : ''}${heightOf(current, id) === null ? '' : ' sized'}${
                    dragging === id ? ' dragging' : ''
                  }`}
                  style={tileStyle(current, id, folded)}
                  aria-label={tile.title}
                >
                  <header
                    class="tile-head draggable"
                    onPointerDown={(event) => {
                      // Buttons in the bar keep their own clicks: only the bar itself starts a move.
                      if ((event.target as HTMLElement).closest('button, input, select, a, .tile-actions')) {
                        return;
                      }
                      startMove(event as PointerEvent, id);
                    }}
                  >
                    <button
                      type="button"
                      class="tile-grip"
                      aria-label={t('tiles.move', { title: tile.title })}
                      title={t('tiles.moveHint')}
                      onPointerDown={(event) => startMove(event as PointerEvent, id)}
                      onKeyDown={(event) => onHandleKey(event as KeyboardEvent, id)}
                    >
                      <span aria-hidden="true">⠿</span>
                    </button>
                    <h2 class="tile-title">{tile.title}</h2>
                    {tile.actions && <div class="tile-actions">{tile.actions}</div>}
                    <button
                      type="button"
                      class="tile-fold"
                      aria-expanded={!folded}
                      aria-label={t(folded ? 'tiles.expand' : 'tiles.collapse', { title: tile.title })}
                      onClick={() => {
                        sfx('click');
                        set(toggleCollapse(layout.peek(), id));
                      }}
                    >
                      <span aria-hidden="true">{folded ? '▸' : '▾'}</span>
                    </button>
                  </header>
                  {!folded && <div class="tile-body">{tile.children}</div>}
                </section>,
              ];
            })}
          </div>,
        ];
      })}
    </section>
  );
}
