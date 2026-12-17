import type { SeqDocument } from '../../state/documents';
import { t } from '../i18n';
import { ViewTiles } from '../studio/tiles/ViewTiles';
import { DatabaseSearch } from './libraries/DatabaseSearch';
import { ExamplePresets } from './libraries/ExamplePresets';
import './libraries/libraries.css';

/**
 * The libraries tab (spec 6): the offline example sequences and the online database search. Opening any record
 * adds a document; this tab belongs to the document only because every tab does.
 */
export function Panel({ doc }: { readonly doc: SeqDocument }) {
  return (
    <div class="libraries-panel">
      <ViewTiles
        docId={doc.id}
        tool="libraries"
        tiles={[
          {
            id: 'examples',
            title: t('newSeq.presetsTitle'),
            actions: <span class="lib-badge accent">{t('newSeq.badgeOffline')}</span>,
            children: (
              <>
                <ExamplePresets variant="cards" />
                <p class="lib-status">{t('newSeq.presetsNote')}</p>
              </>
            ),
          },
          {
            id: 'database',
            title: t('newSeq.dbTitle'),
            actions: <span class="lib-badge cyan">{t('newSeq.badgeNetwork')}</span>,
            children: (
              <>
                <DatabaseSearch />
                <p class="lib-status">{t('newSeq.dbNote')}</p>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
