import { useEffect, useRef, useState } from 'preact/hooks';
import type { RestrictionScan } from '../../engine/restriction';
import { useAnalysis } from '../../state/analysis';
import type { AnalysisTab, SeqDocument } from '../../state/documents';
import { viewOf } from '../../state/view';
import { loadReport, sfx } from '../actions';
import { t } from '../i18n';
import { applySuggestion } from './apply';
import { AUTO_SCAN_LIMIT } from './limits';
import { type Suggestion, suggestionsFor } from './suggest';

/** Identity of a set of proposals: a new one remounts the cards, with their own five seconds. */
const keyOf = (list: readonly Suggestion[]) => list.map((suggestion) => suggestion.id).join('|');

/** How long a set of proposals stays on screen before it gets out of the way. */
export const PROPOSAL_MS = 5000;
/** How long the cards take to fade out once their time is up. */
export const PROPOSAL_FADE_MS = 220;

function Cards({ doc, list }: { readonly doc: SeqDocument; readonly list: readonly Suggestion[] }) {
  const [state, setState] = useState<'on' | 'leaving' | 'gone'>('on');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  // Leaving is a state of its own, so the cards fade and slide out instead of vanishing between two frames.
  const leave = () => {
    clear();
    setState('leaving');
    fade.current = setTimeout(() => setState('gone'), PROPOSAL_FADE_MS);
  };
  const start = () => {
    clear();
    timer.current = setTimeout(leave, PROPOSAL_MS);
  };
  useEffect(() => {
    start();
    return () => {
      clear();
      if (fade.current) clearTimeout(fade.current);
    };
  }, []);

  if (list.length === 0 || state === 'gone') return null;
  return (
    <section
      class={state === 'leaving' ? 'proposal-bar leaving' : 'proposal-bar'}
      aria-label={t('studio.actions')}
      onPointerEnter={clear}
      onPointerLeave={() => state === 'on' && start()}
    >
      {list.map((suggestion) => (
        // The card is a frame around two buttons: the proposal itself and the × that sends it away, so the
        // close button sits inside the card's own border.
        <div key={suggestion.id} class="proposal">
          {/* The top border fills as the five seconds run out, so the card says how long it is staying. */}
          <span class="proposal-timer" aria-hidden="true" />
          <button
            type="button"
            class="proposal-main"
            onClick={() => {
              sfx('click');
              leave();
              applySuggestion(doc, suggestion);
            }}
          >
            <span class="proposal-title">{t(suggestion.titleKey, suggestion.titleParams)}</span>
            <span class="proposal-detail">{t(suggestion.detailKey, suggestion.detailParams)}</span>
          </button>
          <button
            type="button"
            class="proposal-close"
            aria-label={t('studio.dismiss')}
            title={t('studio.dismiss')}
            onClick={leave}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ))}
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

/**
 * The report of what changed while reading the file this document came from: a card like a proposal, so it is
 * seen where the work is, that stays until it is closed.
 */
export function LoadReportCard({ doc }: { readonly doc: SeqDocument }) {
  const report = loadReport.value;
  if (!report || report.docId !== doc.id) return null;
  const { key, params, details } = report.notice;
  return (
    <section class="proposal-bar" role="status" aria-label={t('load.reportLabel')}>
      <div class="proposal report">
        <div class="proposal-main">
          <span class="proposal-title">{t(key, params)}</span>
          {details?.map((detail) => (
            <span key={detail.key} class="proposal-detail">
              {t(detail.key, detail.params)}
            </span>
          ))}
        </div>
        <button
          type="button"
          class="proposal-close"
          aria-label={t('status.dismiss')}
          title={t('status.dismiss')}
          onClick={() => {
            loadReport.value = null;
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </section>
  );
}
