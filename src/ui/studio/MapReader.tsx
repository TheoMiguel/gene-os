import type { SeqDocument } from '../../state/documents';
import { viewOf } from '../../state/view';
import { sfx } from '../actions';
import { t } from '../i18n';
import { fitLineLength } from '../views/sequence/SequencePane';
import { SequenceRenderer } from '../viz/SequenceRenderer';
import { useElementSize } from '../viz/useContainerSize';
import { studioStateOf } from './state';

/**
 * A few lines of the sequence itself under the map, for the tools whose page is not the sequence. It shares the
 * document's view, so the selection, the caret and what is revealed are the same here as in the Sequence tool —
 * reading a couple of bases no longer costs a trip to another page. It folds away, because it is a convenience.
 */
export function MapReader({ doc }: { readonly doc: SeqDocument }) {
  const studio = studioStateOf(doc.id);
  const open = studio.readerOpen.value;
  // The preview is plain text at whatever width it has: the reading modes belong to the Sequence tool, and a
  // line longer than the column would only be cut off here.
  const body = useElementSize();
  const lineLength = fitLineLength(body.width, doc.record.seq.length, 0);

  return (
    <section class={open ? 'map-reader' : 'map-reader folded'} aria-label={t('studio.reader')}>
      <button
        type="button"
        class="map-reader-head"
        aria-expanded={open}
        onClick={() => {
          sfx('click');
          studio.readerOpen.value = !open;
        }}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span class="map-reader-title">{t('studio.reader')}</span>
      </button>
      {open && (
        <div class="map-reader-body" ref={body.ref}>
          <SequenceRenderer
            seq={doc.record.seq}
            alphabet={doc.record.alphabet}
            view={viewOf(doc.id)}
            lineLength={lineLength}
            translations={false}
            label={t('studio.reader')}
          />
        </div>
      )}
    </section>
  );
}
