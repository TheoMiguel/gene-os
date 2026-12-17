// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/preact';
import { columnsFor, SpecSheet, splitUnit } from './SpecSheet';

afterEach(cleanup);

describe('splitUnit', () => {
  it('sets a trailing unit apart, with the space that separates it', () => {
    expect(splitUnit('2,686 bp')).toEqual({ text: '2,686', unit: ' bp' });
    expect(splitUnit('829.60 kDa')).toEqual({ text: '829.60', unit: ' kDa' });
  });

  it('keeps a percent tight against its number', () => {
    expect(splitUnit('50.6%')).toEqual({ text: '50.6', unit: '%' });
  });

  it('leaves a word and a phrase whole, so prose never shrinks', () => {
    expect(splitUnit('Circular')).toEqual({ text: 'Circular', unit: null });
    expect(splitUnit('Plain bases only')).toEqual({ text: 'Plain bases only', unit: null });
    expect(splitUnit('1 745')).toEqual({ text: '1 745', unit: null });
  });
});

describe('columnsFor', () => {
  it('drops columns as the panel narrows, and never goes below one', () => {
    expect(columnsFor(900, 3)).toBe(3);
    expect(columnsFor(600, 3)).toBe(2);
    expect(columnsFor(300, 3)).toBe(1);
    expect(columnsFor(80, 3)).toBe(1);
  });
});

describe('SpecSheet', () => {
  const rows = [
    { id: 'length', label: 'Length', value: '2,686 bp', sub: '2.69 kb' },
    { id: 'gc', label: 'GC content', value: '50.6%', sub: null },
    { id: 'weight', label: 'Weight', value: null, sub: null },
  ];

  it('shows a label, its value and its note on one line, and marks a pending row busy', () => {
    render(<SpecSheet rows={rows} label="Sequence figures" />);
    const panel = screen.getByRole('region', { name: 'Sequence figures' });
    const length = panel.querySelector('[data-kpi="length"]') as HTMLElement;
    expect(length.textContent).toContain('2,686 bp');
    expect(length.textContent).toContain('2.69 kb');
    expect((panel.querySelector('[data-kpi="weight"]') as HTMLElement).getAttribute('aria-busy')).toBe(
      'true',
    );
    expect(length.getAttribute('aria-busy')).toBe('false');
  });

  it('fills its columns top to bottom, as a datasheet reads', () => {
    render(<SpecSheet rows={rows} maxColumns={2} label="Sequence figures" />);
    const columns = [...document.querySelectorAll('.spec-column')].map((column) =>
      [...column.querySelectorAll('[data-kpi]')].map((row) => row.getAttribute('data-kpi')),
    );
    expect(columns).toEqual([['length', 'gc'], ['weight']]);
  });
});
