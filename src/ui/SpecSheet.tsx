import { t } from './i18n';
import { useContainerWidth } from './viz/useContainerSize';

/** One line of a spec sheet: a label on the left, its value on the right and an optional note under it. */
export interface SpecRow {
  readonly id: string;
  readonly label: string;
  /** `null` while the value is still being calculated: the row shows a quiet placeholder instead. */
  readonly value: string | null;
  /** The line under the value, `null` while it is still being calculated, absent when there is none. */
  readonly sub?: string | null;
}

/** Narrowest a column may get before the sheet drops one. */
const MIN_COLUMN_PX = 232;

/** How many columns fit in `width`, never more than `max` and never fewer than one. */
export function columnsFor(width: number, max: number): number {
  return Math.max(1, Math.min(max, Math.floor(width / MIN_COLUMN_PX)));
}

/** Splits `2,686 bp` into the number and its unit, separator and all, so the unit can be set smaller. */
export function splitUnit(value: string): { readonly text: string; readonly unit: string | null } {
  if (value.length > 1 && (value.endsWith('%') || value.endsWith('‰')))
    return { text: value.slice(0, -1), unit: value.slice(-1) };
  const cut = value.lastIndexOf(' ');
  if (cut <= 0) return { text: value, unit: null };
  const tail = value.slice(cut + 1);
  // Only a true unit goes small: a word with no digits in it, as in `kDa`, and never a second word of prose.
  if (tail.length > 12 || /[0-9]/.test(tail) || value.slice(0, cut).includes(' '))
    return { text: value, unit: null };
  return { text: value.slice(0, cut), unit: ` ${tail}` };
}

/** Column-major fill, as a datasheet reads: the first column runs to its end before the second starts. */
function toColumns<T>(rows: readonly T[], columns: number): T[][] {
  const perColumn = Math.ceil(rows.length / columns);
  const out: T[][] = [];
  for (let start = 0; start < rows.length; start += perColumn) out.push(rows.slice(start, start + perColumn));
  return out;
}

function Row({ row }: { readonly row: SpecRow }) {
  const pending = row.value === null;
  const { text, unit } = splitUnit(row.value ?? '');
  const sub = row.sub;
  return (
    <div class="spec-row" data-kpi={row.id} aria-busy={pending}>
      <span class="spec-label">{row.label}</span>
      <span class="spec-value">
        {pending ? (
          <>
            <span class="spec-skeleton" aria-hidden="true" />
            <span class="visually-hidden">{t('summary.pending')}</span>
          </>
        ) : (
          <>
            {text}
            {/* The unit carries its own separator, so a copy of the row reads `2,686 bp` and `50.6%`. */}
            {unit && <span class="spec-unit">{unit}</span>}
          </>
        )}
      </span>
      {sub !== undefined && (
        <span class="spec-sub">
          {sub === null ? <span class="spec-skeleton small" aria-hidden="true" /> : sub}
        </span>
      )}
    </div>
  );
}

/**
 * The datasheet panel: every figure as a label-left, value-right line, in as many columns as the width
 * allows up to `maxColumns`. One panel rather than a tile each, so the whole set reads top to bottom.
 */
export function SpecSheet({
  rows,
  maxColumns = 2,
  label,
}: {
  readonly rows: readonly SpecRow[];
  readonly maxColumns?: number;
  /** Accessible name of the panel. */
  readonly label?: string;
}) {
  const box = useContainerWidth();
  const columns = columnsFor(box.width, Math.min(maxColumns, rows.length || 1));
  return (
    <section class="bracket-box spec-sheet" ref={box.ref} {...(label ? { 'aria-label': label } : {})}>
      <div class="bracket-inner" />
      <div class="spec-columns">
        {toColumns(rows, columns).map((column) => (
          <div key={column[0]?.id ?? ''} class="spec-column">
            {column.map((row) => (
              <Row key={row.id} row={row} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
