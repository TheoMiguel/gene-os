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
  fixedOrder,
  direction,
}: {
  readonly docId: string;
  /** Which tool this stack belongs to: its layout is kept under this name, which also names the stack. */
  readonly tool: AnalysisTab;
  readonly tiles: readonly TileSpec[];
  readonly fixedOrder?: boolean;
  /** How the stack runs before the user drags a window to an edge. Rows by default. */
  readonly direction?: TileDirection;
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
      <Tiles layout={layout} tiles={tiles} label={label} {...(fixedOrder ? { fixedOrder } : {})} />
    </div>
  );
}
