// @vitest-environment jsdom
import { signal } from '@preact/signals';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { updateSettings } from '../../../state/settings';
import { emptyLayout, heightOf, type TileLayout } from './model';
import { Tiles } from './Tiles';

beforeEach(() => updateSettings({ language: 'en' }));
afterEach(cleanup);

const open = (rows: TileLayout['rows'] | undefined = undefined, minWidth?: number) => {
  const layout = signal(emptyLayout(['one', 'two'], rows ?? [['one', 'two']]));
  render(
    <Tiles
      layout={layout}
      label="Windows"
      tiles={[
        {
          id: 'one',
          title: 'First',
          ...(minWidth === undefined ? {} : { minWidth }),
          children: <p>first</p>,
        },
        { id: 'two', title: 'Second', children: <p>second</p> },
      ]}
    />,
  );
  return layout;
};

const tileOf = (title: string) => screen.getByRole('region', { name: title }) as HTMLElement;

describe('fitting a window to its contents', () => {
  it('gives the row back the height of what is inside it', () => {
    const layout = open();
    layout.value = { ...layout.value, heights: { one: 420, two: 420 } };
    fireEvent.click(screen.getByRole('button', { name: 'Fit First to its contents' }));
    expect(heightOf(layout.value, 'one')).toBeNull();
    expect(heightOf(layout.value, 'two')).toBeNull();
  });

  it('leaves the other row alone', () => {
    const layout = open([['one'], ['two']]);
    layout.value = { ...layout.value, heights: { one: 420, two: 420 } };
    fireEvent.click(screen.getByRole('button', { name: 'Fit First to its contents' }));
    expect(heightOf(layout.value, 'one')).toBeNull();
    expect(heightOf(layout.value, 'two')).toBe(420);
  });

  it('is gone while the window is folded away, where there is no height to give back', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Fold First away' }));
    expect(screen.queryByRole('button', { name: 'Fit First to its contents' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fit Second to its contents' })).toBeTruthy();
  });
});

describe('how narrow a window may be squeezed', () => {
  it('holds a floor under it, so a row breaks rather than crushing what is on it', () => {
    open();
    expect(tileOf('First').style.minWidth).toBe('min(320px, 100%)');
  });

  it('takes the wider floor a view asks for', () => {
    open([['one', 'two']], 380);
    expect(tileOf('First').style.minWidth).toBe('min(380px, 100%)');
  });

  it('never asks for more than the row has, where breaking cannot help', () => {
    open([['one'], ['two']], 900);
    // The floor is written against the row's own width, so a window alone on a row stops at it.
    expect(tileOf('First').style.minWidth).toBe('min(900px, 100%)');
  });

  it('puts the whole title in the bar, which cuts it when there is no room', () => {
    open();
    expect(tileOf('First').querySelector('.tile-title')?.getAttribute('title')).toBe('First');
  });
});
