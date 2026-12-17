import type { Signal } from '@preact/signals';
import type { ComponentChildren, VNode } from 'preact';
import { useRef } from 'preact/hooks';
import { sfx } from '../../actions';
import { t } from '../../i18n';
import {
  dropAtEdge,
  isCollapsed,
  move,
  reconcile,
  resize,
  shareOf,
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
  /** No reordering: the tiles stay where they are, and only fold and resize remain. */
  readonly fixedOrder?: boolean;
}

/**
 * A stack of tiles the user arranges: drag a title bar to reorder, drag the line between two tiles to give one
 * more room, and fold a tile to its title bar. The stack runs down the page or across it, so two tiles can sit
 * side by side. It replaces a selector that showed one pane at a time, so everything stays on screen and the
 * user decides what is big.
 */
/** How close to an edge of the stack a dragged tile must come to turn the layout. */
const EDGE_SHARE = 0.16;

export function Tiles({ layout, tiles, label, fixedOrder }: TilesProps) {
  const current = reconcile(
    layout.value,
    tiles.map((tile) => tile.id),
  );
  const byId = new Map(tiles.map((tile) => [tile.id, tile]));
  const order = current.order.filter((id) => byId.has(id));
  const columns = current.direction === 'columns';
  const stack = useRef<HTMLDivElement | null>(null);

  const set = (next: TileLayout) => {
    layout.value = next;
  };

  /**
   * Drags a title bar: the tile lands where the pointer is when it crosses another tile's middle, and the
   * stack changes direction when the tile is taken to an edge that it does not already run along — drag one
   * to the side and the two sit side by side, drag it back to the top and they stack again.
   */
  const startMove = (event: PointerEvent, id: string) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const onMove = (next: PointerEvent) => {
      const across = layout.peek().direction === 'columns';
      const box = container.getBoundingClientRect();
      const edgeX = box.width * EDGE_SHARE;
      const edgeY = box.height * EDGE_SHARE;
      if (!across && (next.clientX < box.left + edgeX || next.clientX > box.right - edgeX)) {
        set(dropAtEdge(layout.peek(), id, 'columns', next.clientX < box.left + edgeX ? 'start' : 'end'));
        return;
      }
      if (across && (next.clientY < box.top + edgeY || next.clientY > box.bottom - edgeY)) {
        set(dropAtEdge(layout.peek(), id, 'rows', next.clientY < box.top + edgeY ? 'start' : 'end'));
        return;
      }
      const boxes = [...container.querySelectorAll('.tile')].map((node) => node.getBoundingClientRect());
      const index = boxes.findIndex((tile) =>
        across ? next.clientX < tile.left + tile.width / 2 : next.clientY < tile.top + tile.height / 2,
      );
      set(move(layout.peek(), id, index < 0 ? boxes.length - 1 : index));
    };
    const stop = () => {
      handle.releasePointerCapture(event.pointerId);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  /** Drags the line between two tiles: the pixels the pointer moves become shares of the pair's room. */
  const startResize = (event: PointerEvent, before: string, after: string) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    const bar = event.currentTarget as HTMLElement;
    const from = columns ? event.clientX : event.clientY;
    const begin = layout.peek();
    const box = container.getBoundingClientRect();
    const free = (columns ? box.width : box.height) || 1;
    const shares = order
      .filter((id) => !isCollapsed(begin, id))
      .reduce((sum, id) => sum + shareOf(begin, id), 0);
    bar.setPointerCapture(event.pointerId);
    const onMove = (next: PointerEvent) => {
      const moved = (columns ? next.clientX : next.clientY) - from;
      set(resize(begin, before, after, (moved / free) * shares));
    };
    const stop = () => {
      bar.releasePointerCapture(event.pointerId);
      bar.removeEventListener('pointermove', onMove);
      bar.removeEventListener('pointerup', stop);
      bar.removeEventListener('pointercancel', stop);
    };
    bar.addEventListener('pointermove', onMove);
    bar.addEventListener('pointerup', stop);
    bar.addEventListener('pointercancel', stop);
  };

  const onHandleKey = (event: KeyboardEvent, id: string, index: number) => {
    const back = columns ? 'ArrowLeft' : 'ArrowUp';
    const forward = columns ? 'ArrowRight' : 'ArrowDown';
    const step = event.key === back ? -1 : event.key === forward ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    set(move(layout.peek(), id, index + step));
  };

  // One flat list of keyed nodes. A fragment around each tile would hide the keys from the diff, and a folded
  // tile then kept its neighbour's DOM and could not be opened again.
  const nodes: VNode[] = [];
  order.forEach((id, index) => {
    const tile = byId.get(id);
    if (!tile) return;
    const folded = isCollapsed(current, id);
    const previous = order[index - 1];
    if (index > 0 && previous && !folded && !isCollapsed(current, previous)) {
      nodes.push(
        <div
          key={`divider-${id}`}
          class="tile-divider"
          aria-hidden="true"
          onPointerDown={(event) => startResize(event as PointerEvent, previous, id)}
        />,
      );
    }
    nodes.push(
      <section
        key={id}
        class={folded ? 'tile folded' : 'tile'}
        style={
          folded ? { flex: '0 0 auto' } : { flexGrow: shareOf(current, id), flexShrink: 1, flexBasis: '0%' }
        }
        aria-label={tile.title}
      >
        <header class="tile-head">
          {!fixedOrder && (
            <button
              type="button"
              class="tile-grip"
              aria-label={t('tiles.move', { title: tile.title })}
              title={t('tiles.moveHint')}
              onPointerDown={(event) => startMove(event as PointerEvent, id)}
              onKeyDown={(event) => onHandleKey(event as KeyboardEvent, id, index)}
            >
              <span aria-hidden="true">⠿</span>
            </button>
          )}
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
    );
  });

  return (
    <section class={columns ? 'tile-stack columns' : 'tile-stack'} ref={stack} aria-label={label}>
      {nodes}
    </section>
  );
}
