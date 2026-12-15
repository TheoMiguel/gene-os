import type { Progress } from '../../genome/types';
import { t } from '../i18n';

/** Whole percent of a job done. */
export const progressPercent = (progress: Progress) =>
  progress.total > 0 ? Math.min(100, Math.floor((100 * progress.done) / progress.total)) : 0;

/** A labelled progress bar with a Cancel button. */
export function ProgressLine({
  progress,
  label,
  onCancel,
}: {
  readonly progress: Progress;
  readonly label: string;
  readonly onCancel: () => void;
}) {
  return (
    <div class="genome-progress" role="status" aria-live="polite">
      <progress max={100} value={progressPercent(progress)} aria-label={label} />
      <span>{label}</span>
      <button type="button" class="secondary" onClick={onCancel}>
        {t('genome.cancel')}
      </button>
    </div>
  );
}
