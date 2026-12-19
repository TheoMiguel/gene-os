import type { AnalysisTab } from '../../../state/documents';
import { t } from '../../i18n';
import { toolTilesOf } from '../state';
import type { TileDirection } from './model';
import { type TileSpec, Tiles } from './Tiles';

/**
 * A tool's panes as the workspace's windows: every tool lays its sections out in the same stack, so one of
 * them can be folded to its title bar, given more room, or moved, and the arrangement is remembered per
 * document and per tool.
 */
export function ViewTiles({
  docId,
  tool,
  tiles,
  direction,
}: {
  readonly docId: string;
  /** Which tool this stack belongs to: its layout is kept under this name, which also names the stack. */
  readonly tool: AnalysisTab;
  readonly tiles: readonly TileSpec[];
  /**
   * How the stack opens before the user drags a window to an edge: `rows`, `columns`, or the rows
   * themselves, such as `[['what', 'method'], ['run']]`. Rows by default.
   */
  readonly direction?: TileDirection | readonly (readonly string[])[];
}) {
  const layout = toolTilesOf(
    docId,
    tool,
    tiles.map((tile) => tile.id),
    direction,
  );
  const label = t('studio.tilesOf', { tool: t(`tab.${tool}`) });
  return (
    <div class="view-tiles">
      <Tiles layout={layout} tiles={tiles} label={label} />
    </div>
  );
}
