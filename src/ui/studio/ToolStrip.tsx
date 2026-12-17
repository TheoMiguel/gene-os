import { ANALYSIS_TABS, type AnalysisTab, workspace } from '../../state/documents';
import { sfx } from '../actions';
import { t } from '../i18n';

/** One line-art glyph per tool, drawn on a 24×24 grid with the current colour. */
const ICONS: Readonly<Record<AnalysisTab, string>> = {
  summary: 'M4 19h16M7 16V9m4 7V5m4 11v-5m4 5v-8',
  sequence: 'M4 8h16M4 12h16M4 16h10M6 5v3M10 5v3M14 16v3M18 8v4',
  proteins: 'M6 4c0 4 12 4 12 8s-12 4-12 8M6 7h12M6 17h12M8 11h8',
  primers: 'M3 9h12l-3-3M21 15H9l3 3M3 9v0M21 15v0',
  digest: 'M4 12h16M8 6l4 6-4 6M16 6l-1.5 2.2M16 18l-1.5-2.2',
  features: 'M4 7h9l4 5-4 5H4zM8 12h.01',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4',
  codons: 'M4 5h16v14H4zM4 10h16M4 15h16M9 5v14M15 5v14',
  alignment: 'M4 7h16M4 12h11M4 17h16M18 12h2',
  cloning: 'M12 4a8 8 0 1 1-5.6 2.3M6 3v4h4M12 9v6M9 12h6',
  libraries: 'M5 4h6v16H5zM13 4h6v16h-6M8 8h0M16 8h0',
  export: 'M12 3v11M8 10l4 4 4-4M5 20h14',
};

/**
 * How each glyph is placed in the 24×24 box: measured bounding boxes differ, so every one is scaled to the
 * same 16-unit optical size and centred. The stroke does not scale with it, so the icons keep one weight.
 */
const FIT: Readonly<Record<AnalysisTab, string>> = {
  summary: 'translate(0 0) scale(1)',
  sequence: 'translate(0 0) scale(1)',
  proteins: 'translate(0 0) scale(1)',
  primers: 'translate(1.33 1.33) scale(0.889)',
  digest: 'translate(0 0) scale(1)',
  features: 'translate(-0.92 -2.77) scale(1.231)',
  search: 'translate(0 0) scale(1)',
  codons: 'translate(0 0) scale(1)',
  alignment: 'translate(0 0) scale(1)',
  cloning: 'translate(0.69 1.18) scale(0.941)',
  libraries: 'translate(0 0) scale(1)',
  export: 'translate(0.71 1.18) scale(0.941)',
};

function ToolIcon({ tool }: { readonly tool: AnalysisTab }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="tool-icon">
      <path
        d={ICONS[tool]}
        transform={FIT[tool]}
        vector-effect="non-scaling-stroke"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
      />
    </svg>
  );
}

export interface ToolStripProps {
  readonly docId: string;
  readonly active: AnalysisTab;
  /** A folded map column has no width for a row, so its tools run down it instead. */
  readonly vertical?: boolean;
}

/**
 * The tools, as the tool box of an image editor: a row across the top of the map, or a column down it when
 * the map is folded. Each tool is an icon; hovering or focusing one names the page it opens, in the
 * workspace's own type rather than the browser's tooltip.
 */
export function ToolStrip({ docId, active, vertical }: ToolStripProps) {
  const pick = (tool: AnalysisTab) => {
    if (tool !== active) sfx('tab');
    workspace.setActiveTab(docId, tool);
  };
  return (
    <div
      class={vertical ? 'tool-row vertical' : 'tool-row'}
      role="toolbar"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={t('studio.toolsLabel')}
    >
      {ANALYSIS_TABS.map((tool) => {
        const label = t(`tab.${tool}`);
        return (
          <button
            key={tool}
            type="button"
            class={tool === active ? 'tool-btn active' : 'tool-btn'}
            aria-pressed={tool === active}
            aria-label={label}
            onClick={() => pick(tool)}
          >
            <ToolIcon tool={tool} />
            <span class="tool-hint" aria-hidden="true">
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
