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

/** Identity of a set of proposals: a new one remounts the cards, with their own five seconds. */
const keyOf = (list: readonly Suggestion[]) => list.map((suggestion) => suggestion.id).join('|');

/** How long a set of proposals stays on screen before it gets out of the way. */
export const PROPOSAL_MS = 5000;

function Cards({ doc, list }: { readonly doc: SeqDocument; readonly list: readonly Suggestion[] }) {
  const [hidden, setHidden] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const start = () => {
    stop();
    timer.current = setTimeout(() => setHidden(true), PROPOSAL_MS);
  };
  // One timer for the life of this set of proposals: the parent gives the component a new key when the set
  // changes, so there is no stale timer to leave a card on screen.
  useEffect(() => {
    start();
    return stop;
  }, []);

  if (list.length === 0 || hidden) return null;
  return (
    <section
      class="proposal-bar"
      aria-label={t('studio.actions')}
      onPointerEnter={stop}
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
      <button
        type="button"
        class="proposal-close"
        aria-label={t('studio.dismiss')}
        title={t('studio.dismiss')}
        onClick={() => setHidden(true)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </section>
  );
}

function Scanned({ doc, tool }: { readonly doc: SeqDocument; readonly tool: AnalysisTab }) {
  const state = useAnalysis(doc, 'restriction', {});
  const scan: RestrictionScan | null = state.status === 'ready' ? state.value : null;
  const list = suggestionsFor({ record: doc.record, selection: viewOf(doc.id).selection.value, scan }, tool);
  return <Cards key={keyOf(list)} doc={doc} list={list} />;
}

/**
 * What this tool can do with the current selection: "design a PCR for this region" on the primer page, "cut it
 * out with EcoRI + HindIII" on the digest page. The cards float over the tool's page rather than pushing it
 * down, and leave after five seconds so a selection costs the work no room.
 */
export function ProposalBar({ doc, tool }: { readonly doc: SeqDocument; readonly tool: AnalysisTab }) {
  const selection = viewOf(doc.id).selection.value;
  if (doc.record.seq.length > AUTO_SCAN_LIMIT) {
    const list = suggestionsFor({ record: doc.record, selection, scan: null }, tool);
    return <Cards key={keyOf(list)} doc={doc} list={list} />;
  }
  return <Scanned doc={doc} tool={tool} />;
}
