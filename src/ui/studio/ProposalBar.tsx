import type { RestrictionScan } from '../../engine/restriction';
import { useAnalysis } from '../../state/analysis';
import type { AnalysisTab, SeqDocument } from '../../state/documents';
import { viewOf } from '../../state/view';
import { sfx } from '../actions';
import { t } from '../i18n';
import { applySuggestion } from './apply';
import { AUTO_SCAN_LIMIT } from './limits';
import { type Suggestion, suggestionsFor } from './suggest';

function Cards({ doc, list }: { readonly doc: SeqDocument; readonly list: readonly Suggestion[] }) {
  if (list.length === 0) return null;
  return (
    <section class="proposal-bar" aria-label={t('studio.actions')}>
      {list.map((suggestion) => (
        <button
          key={suggestion.id}
          type="button"
          class="proposal"
          onClick={() => {
            sfx('click');
            applySuggestion(doc, suggestion);
          }}
        >
          <span class="proposal-title">{t(suggestion.titleKey, suggestion.titleParams)}</span>
          <span class="proposal-detail">{t(suggestion.detailKey, suggestion.detailParams)}</span>
        </button>
      ))}
    </section>
  );
}

function Scanned({ doc, tool }: { readonly doc: SeqDocument; readonly tool: AnalysisTab }) {
  const state = useAnalysis(doc, 'restriction', {});
  const scan: RestrictionScan | null = state.status === 'ready' ? state.value : null;
  const list = suggestionsFor({ record: doc.record, selection: viewOf(doc.id).selection.value, scan }, tool);
  return <Cards doc={doc} list={list} />;
}

/**
 * What this tool can do with the current selection, at the top of the tool's own page: "design a PCR for this
 * region" on the primer page, "cut it out with EcoRI + HindIII" on the digest page. Only proposals that belong
 * to the tool show, so each page offers its own next step and no panel has to follow the user around.
 */
export function ProposalBar({ doc, tool }: { readonly doc: SeqDocument; readonly tool: AnalysisTab }) {
  const selection = viewOf(doc.id).selection.value;
  if (doc.record.seq.length > AUTO_SCAN_LIMIT) {
    return <Cards doc={doc} list={suggestionsFor({ record: doc.record, selection, scan: null }, tool)} />;
  }
  return <Scanned doc={doc} tool={tool} />;
}
