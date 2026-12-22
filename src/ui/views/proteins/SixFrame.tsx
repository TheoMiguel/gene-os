import { useMemo, useState } from 'preact/hooks';
import { type FrameTranslation, sixFrameTranslation } from '../../../engine/translate';
import type { SeqDocument } from '../../../state/documents';
import { viewOf } from '../../../state/view';
import { copyText } from '../../export/clipboard';
import { reportCopy, reportSave } from '../../export/feedback';
import { downloadSequence } from '../../export/sequence';
import { t } from '../../i18n';
import { ScrollRegion } from './controls';
import { frameLabel } from './orfRows';
import { proteinRecord } from './proteinRecord';

/** Residues of a frame drawn on screen. Copy and export always carry the whole frame. */
export const FRAME_PREVIEW_RESIDUES = 3000;

function FrameCard({
  doc,
  frame,
  protein,
  region,
}: {
  readonly doc: SeqDocument;
  readonly frame: FrameTranslation['frame'];
  readonly protein: string;
  /** The stretch being read, when it is not the whole sequence; it names the file and the FASTA header. */
  readonly region: { readonly start: number; readonly end: number } | null;
}) {
  const label = frameLabel(frame);
  const where = region ? `_${region.start + 1}-${region.end}` : '';
  const name = `${doc.record.name}${where}_frame${label}`;
  const description = region
    ? t('proteins.frames.descriptionRegion', {
        name: doc.record.name,
        frame: label,
        from: (region.start + 1).toLocaleString(),
        to: region.end.toLocaleString(),
      })
    : t('proteins.frames.description', { name: doc.record.name, frame: label });
  return (
    <section class="bracket-box pv-frame-card" aria-label={t('proteins.frames.frame', { frame: label })}>
      <div class="bracket-inner" />
      <div class="pv-detail-head">
        <div>
          <h3 class="pv-detail-title">{t('proteins.frames.frame', { frame: label })}</h3>
          <p class="pv-detail-sub">
            {t('proteins.frames.length', { count: protein.length.toLocaleString() })}
          </p>
        </div>
        <div class="pv-actions">
          <button
            type="button"
            class="chip-btn"
            onClick={async () =>
              reportCopy(await copyText(protein), t('copy.subject.frame', { frame: label }))
            }
          >
            {t('proteins.frames.copy', { frame: label })}
          </button>
          <button
            type="button"
            class="chip-btn"
            onClick={async () =>
              reportSave(await downloadSequence(proteinRecord(name, description, protein), 'fasta'))
            }
          >
            {t('proteins.frames.export', { frame: label })}
          </button>
        </div>
      </div>
      <ScrollRegion label={t('proteins.frames.cardLabel', { frame: label })}>
        {protein.slice(0, FRAME_PREVIEW_RESIDUES)}
      </ScrollRegion>
      {protein.length > FRAME_PREVIEW_RESIDUES && (
        <p class="pv-note">
          {t('proteins.translation.truncated', {
            shown: FRAME_PREVIEW_RESIDUES.toLocaleString(),
            total: protein.length.toLocaleString(),
          })}
        </p>
      )}
    </section>
  );
}

/** Shortest selection worth reading on its own: one codon. */
const MIN_REGION_BASES = 3;

/**
 * The plain translation in all six frames, stops written as `*`. A selection is what the user means by "read
 * this in protein", so the frames follow it while one is made, and a button reads the whole sequence instead.
 */
export function SixFrame({ doc, table }: { readonly doc: SeqDocument; readonly table: number }) {
  const selection = viewOf(doc.id).selection.value;
  const [whole, setWhole] = useState(false);
  const picked =
    selection && selection.end - selection.start >= MIN_REGION_BASES
      ? { start: selection.start, end: selection.end }
      : null;
  const region = whole ? null : picked;
  const seq = region ? doc.record.seq.slice(region.start, region.end) : doc.record.seq;
  const frames = useMemo(() => sixFrameTranslation(seq, { table }), [seq, table]);
  return (
    <div class="pv-frames">
      {picked && (
        <p class="pv-scope">
          <span>
            {region
              ? t('proteins.frames.scopeRegion', {
                  from: (region.start + 1).toLocaleString(),
                  to: region.end.toLocaleString(),
                  bases: (region.end - region.start).toLocaleString(),
                })
              : t('proteins.frames.scopeWhole', { bases: doc.record.seq.length.toLocaleString() })}
          </span>
          <button type="button" class="chip-btn" onClick={() => setWhole(!whole)}>
            {t(region ? 'proteins.frames.readWhole' : 'proteins.frames.readRegion', {
              from: (picked.start + 1).toLocaleString(),
              to: picked.end.toLocaleString(),
            })}
          </button>
        </p>
      )}
      {frames.map(({ frame, protein }) => (
        <FrameCard key={frame} doc={doc} frame={frame} protein={protein} region={region} />
      ))}
    </div>
  );
}
