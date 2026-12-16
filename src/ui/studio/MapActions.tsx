import type { SeqDocument } from '../../state/documents';
import { viewOf } from '../../state/view';
import { sfx } from '../actions';
import { t } from '../i18n';
import { applySuggestion } from './apply';
import { type Suggestion, suggestionsFor } from './suggest';

const LABELS = { designPcr: 'map.action.pcr', clone: 'map.action.clone' } as const;

/**
 * The two shortcuts that sit on the map while a region is selected: design a PCR for it, or take it into the
 * cloning designer. They pulse so the user sees that the selection has opened something, and each says what
 * it will do when the pointer or the keyboard reaches it.
 */
export function MapActions({ doc }: { readonly doc: SeqDocument }) {
  const selection = viewOf(doc.id).selection.value;
  if (!selection) return null;
  const context = { record: doc.record, selection, scan: null };
  const found: Suggestion[] = [
    ...suggestionsFor(context, 'primers').filter((one) => one.action.kind === 'designPcr'),
    ...suggestionsFor(context, 'cloning').filter((one) => one.action.kind === 'clone'),
  ];
  if (found.length === 0) return null;

  return (
    <div class="map-actions">
      {found.map((suggestion) => {
        const key = suggestion.action.kind === 'designPcr' ? 'designPcr' : 'clone';
        return (
          <button
            key={suggestion.id}
            type="button"
            class="map-action"
            aria-label={t(suggestion.titleKey, suggestion.titleParams)}
            onClick={() => {
              sfx('click');
              applySuggestion(doc, suggestion);
            }}
          >
            <span class="map-action-face" aria-hidden="true">
              {t(LABELS[key])}
            </span>
            <span class="map-action-hint" aria-hidden="true">
              <span class="map-action-title">{t(suggestion.titleKey, suggestion.titleParams)}</span>
              <span class="map-action-detail">{t(suggestion.detailKey, suggestion.detailParams)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
