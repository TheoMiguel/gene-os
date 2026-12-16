import type { SeqDocument } from '../../state/documents';
import { workspace } from '../../state/documents';
import { viewOf } from '../../state/view';
import { digestStateOf } from '../views/digest/state';
import { runDesign } from '../views/primers/runDesign';
import { primersStateOf } from '../views/primers/state';
import { searchFormOf } from '../views/search/form';
import { designSectionId, fragmentSectionId } from '../views/sections';
import type { Suggestion } from './suggest';

/**
 * Takes a proposal: fills in the tool it belongs to and opens that tool. Everything a proposal needs is in its
 * action, so the panel that offers them never touches view state itself.
 */
export function applySuggestion(doc: SeqDocument, suggestion: Suggestion): void {
  const { action } = suggestion;
  const view = viewOf(doc.id);

  switch (action.kind) {
    case 'designPcr': {
      const state = primersStateOf(doc.id);
      state.regionStart.value = String(action.span.start + 1);
      state.regionEnd.value = String(action.span.end);
      runDesign({
        seq: doc.record.seq,
        topology: doc.record.topology,
        region: action.span,
        inputs: state.inputs.value,
        conditions: state.conditions.value,
        design: state.design,
        pair: state.pair,
      });
      break;
    }
    case 'oligo': {
      const state = primersStateOf(doc.id);
      state.forward.value = action.seq;
      break;
    }
    case 'digest': {
      digestStateOf(doc.id).chosen.value = action.enzymes;
      break;
    }
    case 'translate':
    case 'clone':
    case 'annotate': {
      view.select(action.span.start, action.span.end);
      view.reveal(action.span.start);
      break;
    }
    case 'findMotif': {
      const form = searchFormOf(view);
      form.value = { ...form.value, kind: 'text', query: action.seq, scope: 'whole' };
      break;
    }
  }

  workspace.setActiveTab(doc.id, suggestion.tool);
  scrollToSection(sectionFor(doc.id, suggestion));
}

/** The section of the tool that answers the proposal, when it is not the first thing on the page. */
function sectionFor(docId: string, suggestion: Suggestion): string | null {
  if (suggestion.action.kind === 'designPcr') return designSectionId(docId);
  if (suggestion.action.kind === 'digest') return fragmentSectionId(docId);
  return null;
}

/**
 * Brings the section into view once the tool has rendered. Two frames, because the first paints the new tool
 * and the second has the section in the document. Outside a browser this does nothing.
 */
function scrollToSection(id: string | null): void {
  if (!id || typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const element = document.getElementById(id);
      element?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }),
  );
}
