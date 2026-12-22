// @vitest-environment jsdom
import { signal } from '@preact/signals';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { updateSettings } from '../../../state/settings';
import { emptyLayout, heightOf, type TileLayout } from './model';
import { Tiles } from './Tiles';

beforeEach(() => updateSettings({ language: 'en' }));
afterEach(cleanup);

const open = (rows: TileLayout['rows'] | undefined = undefined) => {
  const layout = signal(emptyLayout(['one', 'two'], rows ?? [['one', 'two']]));
  render(
    <Tiles
      layout={layout}
      label="Windows"
      tiles={[
        { id: 'one', title: 'First', children: <p>first</p> },
        { id: 'two', title: 'Second', children: <p>second</p> },
      ]}
    />,
  );
  return layout;
};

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
