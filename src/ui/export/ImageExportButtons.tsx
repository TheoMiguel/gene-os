import { t } from '../i18n';
import { reportSave } from './feedback';
import { downloadPng, downloadSvg } from './svg';

interface ImageExportButtonsProps {
  /** File name without extension. */
  readonly name: string;
  /** Returns the rendered `<svg>` to save, read when a button is clicked. */
  readonly getSvg: () => SVGSVGElement | null;
}

/**
 * The two export buttons of any rendered `<svg>` — a chart, a map, the gel. They read `SVG` and `PNG`,
 * which is what the user is choosing between; the longer "Save SVG" stays as the accessible name.
 */
export function ImageExportButtons({ name, getSvg }: ImageExportButtonsProps) {
  const save = async (kind: 'svg' | 'png') => {
    const svg = getSvg();
    if (!svg) return;
    reportSave(await (kind === 'svg' ? downloadSvg(svg, name) : downloadPng(svg, name)));
  };
  return (
    <span class="export-buttons">
      <button
        type="button"
        class="export-button"
        aria-label={t('export.svg')}
        onClick={() => void save('svg')}
      >
        {t('export.svgShort')}
      </button>
      <button
        type="button"
        class="export-button"
        aria-label={t('export.png')}
        onClick={() => void save('png')}
      >
        {t('export.pngShort')}
      </button>
    </span>
  );
}
