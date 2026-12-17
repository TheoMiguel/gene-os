import type { Signal } from '@preact/signals';
import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { sfx } from '../../actions';
import { t } from '../../i18n';
import {
  clearRowHeight,
  dropAtEdge,
  heightOf,
  isCollapsed,
  move,
  reconcile,
  resize,
  setDirection,
  setRowHeight,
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
}

/**
 * A stack of tiles the user arranges: drag a title bar to reorder, drag the line between two tiles to give one
 * more room, and fold a tile to its title bar. The stack runs down the page or across it, so two tiles can sit
 * side by side. It replaces a selector that showed one pane at a time, so everything stays on screen and the
 * user decides what is big.
 */
/** How wide the band at each end of the stack is, where a dragged tile can turn the stack over. */
const TURN_BAND_PX = 96;

/**
 * How far the pointer must travel across the stack before that band counts. Without it a grip, which sits at
 * the start of a title bar and so begins inside the band, turned the stack over the moment it was picked up.
 */
const TURN_TRAVEL_PX = 140;

/** How far the pointer must pass a neighbour's middle before the tiles swap, so a swap never flutters. */
const SWAP_SLACK_PX = 8;

/**
 * How one tile takes its room. Side by side, the tiles share the stack's width by their shares, so no space
 * is left over. Stacked, a tile is as tall as what is in it until a drag gives it a height, so a stack holds
 * no blank space of its own.
 */
function tileStyle(layout: TileLayout, id: string, folded: boolean, columns: boolean) {
  if (folded) return { flex: '0 0 auto' };
  const height = heightOf(layout, id);
  if (columns) {
    const width = { flexGrow: shareOf(layout, id), flexShrink: 1, flexBasis: '0%' };
    return height === null ? width : { ...width, height: `${Math.round(height)}px` };
  }
  return height === null ? { flex: '0 0 auto' } : { flex: '0 0 auto', height: `${Math.round(height)}px` };
}

/** The tallest a window may be dragged: what it holds, but never more of the screen than this. */
const screenCap = () => Math.round(window.innerHeight * 0.84);

export function Tiles({ layout, tiles, label }: TilesProps) {
  const current = reconcile(
    layout.value,
    tiles.map((tile) => tile.id),
  );
  const byId = new Map(tiles.map((tile) => [tile.id, tile]));
  const order = current.order.filter((id) => byId.has(id));
  const columns = current.direction === 'columns';
  const stack = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const seen = useRef(new Map<string, { x: number; y: number }>());

  const set = (next: TileLayout) => {
    layout.value = next;
  };

  /**
   * Windows slide to where they have moved rather than jumping: every render notes where each one was, and
   * one that has moved since is animated from there back to none. The window under the pointer is left
   * alone, because it is already following the pointer.
   */
  useLayoutEffect(() => {
    const container = stack.current;
    if (!container) return;
    const now = new Map<string, { x: number; y: number }>();
    for (const node of container.querySelectorAll<HTMLElement>('.tile')) {
      const id = node.dataset.tile;
      if (!id) continue;
      const box = node.getBoundingClientRect();
      now.set(id, { x: box.x, y: box.y });
      const before = seen.current.get(id);
      if (!before || id === dragging) continue;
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

  /**
   * Drags a title bar. The tile swaps with a neighbour once the pointer is clearly past that neighbour's
   * middle — the dragged tile's own box is left out of the comparison, so the swap it just made cannot
   * immediately undo itself. Carrying a tile a long way across the stack and into the band at either side
   * stands the tiles as columns, and carrying one up or down into the band at the top or the bottom stacks
   * them as rows again; it happens at most once per drag, so a drag across the page cannot turn the stack
   * over and over, and the travel it asks for keeps a grip, which already sits near the left edge, from
   * turning the stack the moment it is picked up.
   */
  const startMove = (event: PointerEvent, id: string) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    setDragging(id);
    const startX = event.clientX;
    const startY = event.clientY;
    let turned = false;
    const onMove = (next: PointerEvent) => {
      const live = layout.peek();
      const across = live.direction === 'columns';
      const box = container.getBoundingClientRect();
      if (!turned) {
        const nearStart = next.clientX < box.left + TURN_BAND_PX;
        const nearEnd = next.clientX > box.right - TURN_BAND_PX;
        const nearTop = next.clientY < box.top + TURN_BAND_PX;
        const nearBottom = next.clientY > box.bottom - TURN_BAND_PX;
        if (!across && (nearStart || nearEnd) && Math.abs(next.clientX - startX) > TURN_TRAVEL_PX) {
          turned = true;
          set(dropAtEdge(live, id, 'columns', nearStart ? 'start' : 'end'));
          return;
        }
        if (across && (nearTop || nearBottom) && Math.abs(next.clientY - startY) > TURN_TRAVEL_PX) {
          turned = true;
          set(dropAtEdge(live, id, 'rows', nearTop ? 'start' : 'end'));
          return;
        }
      }
      const others = [...container.querySelectorAll<HTMLElement>('.tile')]
        .map((node) => ({ id: node.dataset.tile ?? '', box: node.getBoundingClientRect() }))
        .filter((tile) => tile.id !== '' && tile.id !== id);
      const at = across ? next.clientX : next.clientY;
      const from = live.order.indexOf(id);
      for (const other of others) {
        const middle = across ? other.box.left + other.box.width / 2 : other.box.top + other.box.height / 2;
        const index = live.order.indexOf(other.id);
        if (index < 0) continue;
        if (index > from && at > middle + SWAP_SLACK_PX) {
          set(move(live, id, index));
          return;
        }
        if (index < from && at < middle - SWAP_SLACK_PX) {
          set(move(live, id, index));
          return;
        }
      }
    };
    const stop = () => {
      setDragging(null);
      handle.releasePointerCapture(event.pointerId);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  /**
   * Drags the line between two tiles. Side by side, the pixels become shares of the stack's width, so the
   * columns always fill it. Stacked, the line gives the row above it a height: a row starts as tall as what
   * is in it and can be pulled shorter, which makes it scroll, but never taller, which would only add blank
   * space. Pulled back down to its contents it follows them again.
   */
  const startResize = (event: PointerEvent, before: string, after: string) => {
    if (event.button !== 0) return;
    const container = stack.current;
    if (!container) return;
    event.preventDefault();
    const bar = event.currentTarget as HTMLElement;
    const from = columns ? event.clientX : event.clientY;
    const begin = layout.peek();
    bar.setPointerCapture(event.pointerId);

    if (columns) {
      const box = container.getBoundingClientRect();
      const free = box.width || 1;
      const shares = order
        .filter((id) => !isCollapsed(begin, id))
        .reduce((sum, id) => sum + shareOf(begin, id), 0);
      const onMove = (next: PointerEvent) => {
        set(resize(begin, before, after, ((next.clientX - from) / free) * shares));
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
      return;
    }

    const node = container.querySelector<HTMLElement>(`.tile[data-tile="${before}"]`);
    // The ceiling is the screen, not the contents: a pane that fills its window reports only what it was
    // given, and measuring that would stop the window being pulled open again after it had been shortened.
    const ceiling = screenCap();
    const startHeight = node?.getBoundingClientRect().height ?? ceiling;
    container.classList.add('live');
    const onMove = (next: PointerEvent) => {
      set(setRowHeight(begin, before, startHeight + (next.clientY - from), ceiling));
    };
    const stop = () => {
      container.classList.remove('live');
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
          title={t('tiles.resetHeight')}
          aria-hidden="true"
          onPointerDown={(event) => startResize(event as PointerEvent, previous, id)}
          onDblClick={() => set(clearRowHeight(layout.peek(), previous))}
        />,
      );
    }
    nodes.push(
      <section
        key={id}
        data-tile={id}
        class={`tile${folded ? ' folded' : ''}${heightOf(current, id) === null ? '' : ' sized'}${
          dragging === id ? ' dragging' : ''
        }`}
        style={tileStyle(current, id, folded, columns)}
        aria-label={tile.title}
      >
        <header
          class="tile-head draggable"
          onPointerDown={(event) => {
            // Buttons in the bar keep their own clicks: only the bar itself starts a move.
            if ((event.target as HTMLElement).closest('button, input, select, a, .tile-actions')) return;
            startMove(event as PointerEvent, id);
          }}
        >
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
          <h2 class="tile-title">{tile.title}</h2>
          {tile.actions && <div class="tile-actions">{tile.actions}</div>}
          <button
            type="button"
            class="tile-turn"
            aria-label={t(columns ? 'tiles.stackRows' : 'tiles.sideBySide')}
            title={t(columns ? 'tiles.stackRows' : 'tiles.sideBySide')}
            aria-pressed={columns}
            onClick={() => {
              sfx('click');
              set(setDirection(layout.peek(), columns ? 'rows' : 'columns'));
            }}
          >
            <span aria-hidden="true">{columns ? '▤' : '▥'}</span>
          </button>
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
