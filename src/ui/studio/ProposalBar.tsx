import { useEffect, useRef, useState } from 'preact/hooks';
import type { RestrictionScan } from '../../engine/restriction';
import { useAnalysis } from '../../state/analysis';
import type { AnalysisTab, SeqDocument } from '../../state/documents';
import { viewOf } from '../../state/view';
import { sfx } from '../actions';
import { t } from '../i18n';
import { applySuggestion } from './apply';
import { AUTO_SCAN_LIMIT } from './limits';
import { type Suggestion, suggestionsFor } from './suggest';

/** How long a set of proposals stays on screen before it gets out of the way. */
export const PROPOSAL_MS = 5000;

function Cards({ doc, list }: { readonly doc: SeqDocument; readonly list: readonly Suggestion[] }) {
  const key = list.map((suggestion) => suggestion.id).join('|');
  const [shown, setShown] = useState(key);
  const [hidden, setHidden] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A new set of proposals starts its own five seconds; pointing at the cards holds them until the pointer leaves.
  const start = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHidden(true), PROPOSAL_MS);
  };
  if (key !== shown) {
    setShown(key);
    setHidden(false);
  }
  useEffect(() => {
    if (key === '') return;
    start();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [key]);

  if (list.length === 0 || hidden) return null;
  return (
    <section
      class="proposal-bar"
      aria-label={t('studio.actions')}
      onPointerEnter={() => {
        if (timer.current) clearTimeout(timer.current);
      }}
      onPointerLeave={start}
    >
      {list.map((suggestion) => (
        <button
          key={suggestion.id}
          type="button"
          class="proposal"
          onClick={() => {
            sfx('click');
            setHidden(true);
            applySuggestion(doc, suggestion);
          }}
        >
          {/* The top border fills as the five seconds run out, so the card says how long it is staying. */}
          <span class="proposal-timer" aria-hidden="true" />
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
 * What this tool can do with the current selection: "design a PCR for this region" on the primer page, "cut it
 * out with EcoRI + HindIII" on the digest page. The cards float over the tool's page rather than pushing it
 * down, and leave after five seconds so a selection costs the work no room.
 */
export function ProposalBar({ doc, tool }: { readonly doc: SeqDocument; readonly tool: AnalysisTab }) {
  const selection = viewOf(doc.id).selection.value;
  if (doc.record.seq.length > AUTO_SCAN_LIMIT) {
    return <Cards doc={doc} list={suggestionsFor({ record: doc.record, selection, scan: null }, tool)} />;
  }
  return <Scanned doc={doc} tool={tool} />;
}
