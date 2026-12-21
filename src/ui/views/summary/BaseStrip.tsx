import { useRef } from 'preact/hooks';
import type { Language } from '../../../state/settings';
import { t } from '../../i18n';
import { splitUnit } from '../../SpecSheet';
import { useContainerWidth } from '../../viz/useContainerSize';
import { type CompositionRow, formatInt, formatPercent, OTHER_LETTER, stripSegments } from './model';

const STRIP_HEIGHT = 18;
const LEGEND_TOP = STRIP_HEIGHT + 20;
const LEGEND_ROW = 18;
const LEGEND_ITEM = 200;

const BASE_CLASS: Readonly<Record<string, string>> = {
  A: 'base-a',
  C: 'base-c',
  G: 'base-g',
  T: 'base-t',
  U: 'base-t',
};

const BASE_NAME = {
  A: 'summary.strip.base.A',
  C: 'summary.strip.base.C',
  G: 'summary.strip.base.G',
  T: 'summary.strip.base.T',
  U: 'summary.strip.base.U',
} as const;

function baseName(letter: string): string | null {
  return letter in BASE_NAME ? t(BASE_NAME[letter as keyof typeof BASE_NAME]) : null;
}

/** One base as a spec-sheet line: swatch, letter and name on the left, its share on the right, the count under it. */
function BaseRow({ row, language }: { readonly row: CompositionRow; readonly language: Language }) {
  const name = baseName(row.letter);
  const { text, unit } = splitUnit(formatPercent(row.fraction, language));
  return (
    <div class="spec-row base-row" data-base={row.letter}>
      <span class="spec-label">
        <svg class="base-swatch" width={10} height={10} aria-hidden="true">
          <rect class={BASE_CLASS[row.letter] ?? 'base-other'} width={10} height={10} />
        </svg>
        {row.letter === OTHER_LETTER ? t('summary.strip.other') : row.letter}
        {name && <span class="base-name">{name}</span>}
      </span>
      <span class="spec-value">
        {text}
        {unit && <span class="spec-unit">{unit}</span>}
      </span>
      <span class="spec-sub">{t('summary.strip.count', { count: formatInt(row.count, language) })}</span>
    </div>
  );
}

/**
 * The original's base-composition strip: one horizontal bar split by base, with a legend of counts and shares.
 * It is an SVG, so the legend lines up with the bar at any width. With `list`, the legend becomes one spec-sheet line per
 * base under the bar, for a panel tall enough to give each its own row.
 */
export function BaseStrip({
  rows,
  language,
  list = false,
}: {
  readonly rows: readonly CompositionRow[];
  readonly language: Language;
  readonly list?: boolean;
}) {
  const { ref, width } = useContainerWidth();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const segments = stripSegments(rows);
  const label = (row: CompositionRow) =>
    row.letter === OTHER_LETTER ? t('summary.strip.other') : row.letter;
  const parts = rows.map((row) => `${label(row)} ${formatPercent(row.fraction, language)}`).join(', ');
  const perRow = Math.max(1, Math.floor(width / LEGEND_ITEM));
  const height = list ? STRIP_HEIGHT : LEGEND_TOP + Math.ceil(rows.length / perRow) * LEGEND_ROW - 6;

  return (
    <div class={`base-strip-box${list ? ' listed' : ''}`} ref={ref}>
      <svg
        ref={svgRef}
        class="base-strip"
        width={width}
        height={height}
        role="img"
        aria-label={t('summary.strip.label', { parts })}
      >
        <title>{t('summary.strip.title')}</title>
        <rect class="base-strip-track" x={0} y={0} width={width} height={STRIP_HEIGHT} />
        {segments.map((segment) =>
          segment.fraction > 0 ? (
            <rect
              key={segment.letter}
              class={BASE_CLASS[segment.letter] ?? 'base-other'}
              x={segment.offset * width}
              y={0}
              width={Math.max(0.5, segment.fraction * width)}
              height={STRIP_HEIGHT}
            />
          ) : null,
        )}
        {!list &&
          rows.map((row, index) => (
            <g
              key={row.letter}
              transform={`translate(${(index % perRow) * LEGEND_ITEM} ${LEGEND_TOP + Math.floor(index / perRow) * LEGEND_ROW})`}
            >
              <rect class={BASE_CLASS[row.letter] ?? 'base-other'} x={0} y={-9} width={10} height={10} />
              <text class="base-strip-text" x={16} y={0}>
                {`${label(row)}: ${formatInt(row.count, language)} (${formatPercent(row.fraction, language)})`}
              </text>
            </g>
          ))}
      </svg>
      {list && (
        <div class="base-rows">
          {rows.map((row) => (
            <BaseRow key={row.letter} row={row} language={language} />
          ))}
        </div>
      )}
    </div>
  );
}
