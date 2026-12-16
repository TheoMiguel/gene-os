import type { SeqRecord } from '../../../engine/types';
import { copyText } from '../../export/clipboard';
import { reportCopy } from '../../export/feedback';
import { t } from '../../i18n';
import { type KpiCardData, kpiText } from './Kpis';
import { recordLine } from './model';

/**
 * One line for the record itself: what the file calls it, its accession, and its organism when that is not
 * already in the name. Beside it, the button that copies the cards.
 */
export function RecordHeader({
  record,
  cards,
}: {
  readonly record: SeqRecord;
  readonly cards: readonly KpiCardData[];
}) {
  const { title, accession, organism } = recordLine(record);
  const copy = async () => reportCopy(await copyText(kpiText(cards)));
  return (
    <header class="summary-record">
      <p class="summary-description">{title === '' ? t('summary.record.noDescription') : title}</p>
      {accession && <span class="summary-meta">{accession}</span>}
      {organism && <span class="summary-meta">{organism}</span>}
      <button type="button" class="export-button" onClick={() => void copy()}>
        {t('summary.copy')}
      </button>
    </header>
  );
}
