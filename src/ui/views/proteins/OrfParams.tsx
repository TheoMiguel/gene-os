import { ALL_FRAMES, type Frame, GENETIC_CODES } from '../../../engine/translate';
import type { Topology } from '../../../engine/types';
import { t } from '../../i18n';
import { NumberField, SegmentedField, SelectField, ToggleGroup } from './controls';
import { frameLabel } from './orfRows';
import type { OrfSettings } from './orfSession';

const START_OPTIONS = [
  { value: 'atg', label: 'proteins.start.atg' },
  { value: 'atg-gtg-ttg', label: 'proteins.start.three' },
  { value: 'table', label: 'proteins.start.table' },
] as const;

interface OrfParamsProps {
  readonly docId: string;
  readonly settings: OrfSettings;
  readonly topology: Topology;
  readonly advanced: boolean;
  readonly onChange: (patch: Partial<OrfSettings>) => void;
}

/**
 * The ORF search controls. A student sees the minimum length and the start-codon set; advanced mode adds the
 * strands and frames, the genetic code and the reporting options.
 */
export function OrfParams({ docId, settings, topology, advanced, onChange }: OrfParamsProps) {
  const toggleFrame = (frame: Frame, on: boolean) =>
    onChange({ frames: ALL_FRAMES.filter((f) => (f === frame ? on : settings.frames.includes(f))) });

  return (
    <div class="pv-params">
      <NumberField
        id={`${docId}-orf-min`}
        label={t('proteins.param.minCodons')}
        value={settings.minCodons}
        min={1}
        max={100000}
        onCommit={(minCodons) => onChange({ minCodons })}
      />
      <SegmentedField
        legend={t('proteins.param.startCodons')}
        name={`${docId}-orf-start`}
        value={settings.startCodons}
        options={START_OPTIONS.map((option) => ({ value: option.value, label: t(option.label) }))}
        onChange={(startCodons) => onChange({ startCodons })}
      />
      {advanced && (
        <>
          <ToggleGroup
            legend={t('proteins.param.frames')}
            options={ALL_FRAMES.map((frame) => ({
              value: frame,
              label: frameLabel(frame),
              on: settings.frames.includes(frame),
            }))}
            onToggle={(frame, on) => toggleFrame(frame, on)}
          />
          <SelectField
            id={`${docId}-orf-code`}
            label={t('proteins.param.table')}
            value={settings.table}
            options={GENETIC_CODES.map((code) => ({ value: code.id, label: `${code.id}. ${code.name}` }))}
            onChange={(table) => onChange({ table })}
          />
          <NumberField
            id={`${docId}-orf-window`}
            label={t('proteins.param.window')}
            value={settings.hydropathyWindow}
            min={3}
            max={51}
            onCommit={(hydropathyWindow) => onChange({ hydropathyWindow })}
          />
          {/* Two long labels: stacked, they take one column of the row instead of two. */}
          <ToggleGroup
            legend={t('proteins.param.report')}
            column
            options={[
              { value: 'allStarts', label: t('proteins.param.allStarts'), on: !settings.longestOnly },
              ...(topology === 'linear'
                ? [
                    {
                      value: 'openEnded',
                      label: t('proteins.param.openEnded'),
                      on: settings.openEnded,
                    },
                  ]
                : []),
            ]}
            onToggle={(option, on) =>
              onChange(option === 'allStarts' ? { longestOnly: !on } : { openEnded: on })
            }
          />
        </>
      )}
    </div>
  );
}
