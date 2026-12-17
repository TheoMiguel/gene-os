import { useMemo, useState } from 'preact/hooks';
import { GENETIC_CODES } from '../../../engine/translate';
import { useAnalysis } from '../../../state/analysis';
import type { SeqDocument } from '../../../state/documents';
import { settings as appSettings, useAdvanced } from '../../../state/settings';
import { viewOf } from '../../../state/view';
import { t } from '../../i18n';
import { Table, type TableColumn } from '../../table';
import { SegmentedField, SelectField } from './controls';
import { OrfMap } from './OrfMap';
import { OrfParams } from './OrfParams';
import { frameLabel, type OrfRow, orfRows } from './orfRows';
import { type OrfSettings, orfSessionOf, resolveSelectedOrf, scanParams, selectOrf } from './orfSession';
import { HydropathyBlock, ProteinInspector, Translation } from './ProteinDetail';
import { SixFrame } from './SixFrame';

type Mode = 'orfs' | 'frames';

const grouped = (value: unknown) => Number(value).toLocaleString();
/** The table's own furniture (filter row, header, borders) and one row, in px; see `ui/table`. */
const TABLE_CHROME_PX = 78;
const TABLE_ROW_PX = 28;
const TABLE_MAX_PX = 340;

function useColumns(): readonly TableColumn<OrfRow>[] {
  const language = appSettings.value.language;
  // Only what picks an ORF out of the list: everything about the protein itself is in the summary below.
  return useMemo(
    () => [
      { id: 'id', header: t('proteins.col.id'), value: (row) => row.id, width: 62 },
      { id: 'frame', header: t('proteins.col.frame'), value: (row) => frameLabel(row.frame), width: 52 },
      {
        id: 'start',
        header: t('proteins.col.start'),
        type: 'number',
        value: (row) => row.start,
        format: grouped,
        width: 64,
      },
      {
        id: 'end',
        header: t('proteins.col.end'),
        type: 'number',
        value: (row) => row.end,
        format: grouped,
        width: 64,
      },
      {
        id: 'startCodon',
        header: t('proteins.col.startCodon'),
        value: (row) => row.orf.startCodon,
        width: 62,
      },
      {
        id: 'stopCodon',
        header: t('proteins.col.stopCodon'),
        value: (row) => row.orf.stopCodon ?? '',
        width: 62,
      },
    ],
    [language],
  );
}

/** The Proteins view of a DNA or RNA record: ORF search, map, table and the selected ORF's protein. */
export function OrfsView({ doc }: { readonly doc: SeqDocument }) {
  const advanced = useAdvanced();
  const session = orfSessionOf(doc.id);
  const settings = session.settings.value;
  const view = viewOf(doc.id);
  const columns = useColumns();
  const [mode, setMode] = useState<Mode>('orfs');
  const { record } = doc;

  const state = useAnalysis(doc, 'orfs', scanParams(settings));
  const rows = useMemo(
    () => (state.status === 'ready' ? orfRows(state.value, record.seq.length) : []),
    [state, record.seq.length],
  );
  const selectedOrf =
    state.status === 'ready'
      ? resolveSelectedOrf(state.value, session.picked.value, view.selection.value)
      : null;
  const selected = rows.find((row) => row.orf === selectedOrf) ?? null;
  const change = (patch: Partial<OrfSettings>) => {
    session.settings.value = { ...settings, ...patch };
  };

  return (
    <div class="pv">
      <div class="bracket-box pv-card pv-controls">
        <div class="bracket-inner" />
        <SegmentedField
          legend={t('proteins.mode')}
          name={`${doc.id}-pv-mode`}
          value={mode}
          options={[
            { value: 'orfs' as Mode, label: t('proteins.mode.orfs') },
            { value: 'frames' as Mode, label: t('proteins.mode.frames') },
          ]}
          onChange={setMode}
        />
        {mode === 'orfs' ? (
          <OrfParams
            docId={doc.id}
            settings={settings}
            topology={record.topology}
            advanced={advanced}
            onChange={change}
          />
        ) : (
          advanced && (
            <SelectField
              id={`${doc.id}-frames-code`}
              label={t('proteins.param.table')}
              value={settings.table}
              options={GENETIC_CODES.map((code) => ({ value: code.id, label: `${code.id}. ${code.name}` }))}
              onChange={(table) => change({ table })}
            />
          )
        )}
      </div>

      {mode === 'frames' ? (
        <SixFrame doc={doc} table={settings.table} />
      ) : state.status === 'pending' ? (
        <p class="pv-status" role="status">
          {t('proteins.scanning')}
        </p>
      ) : state.status === 'failed' ? (
        <p class="pv-status pv-failed" role="alert">
          {t('proteins.failed', { reason: state.reason })}
        </p>
      ) : (
        <>
          <div class="bracket-box pv-stage">
            <div class="bracket-inner" />
            <div class="pv-stage-col">
              <h2 class="stage-title">{t('proteins.stage.dna')}</h2>
              <OrfMap
                rows={rows}
                seqLength={record.seq.length}
                features={record.features}
                selected={selected}
                onSelect={(row) => selectOrf(doc.id, row.orf)}
                exportName={`${record.name}-orf-map`}
              />
            </div>
            {/* The list of ORFs belongs beside the map it picks from, not under everything else. */}
            <div class="pv-stage-col">
              <h2 class="stage-title">{t('proteins.stage.list')}</h2>
              {rows.length === 0 ? (
                <p class="pv-status">{t('proteins.empty.hint', { count: settings.minCodons })}</p>
              ) : (
                // The table is as tall as its rows, up to a cap: three ORFs should not leave a field of nothing.
                <div
                  class="pv-table"
                  style={{
                    height: `${Math.min(TABLE_MAX_PX, TABLE_CHROME_PX + rows.length * TABLE_ROW_PX)}px`,
                  }}
                >
                  <Table
                    label={t('proteins.table.label')}
                    columns={columns}
                    rows={rows}
                    exportName={`${record.name}-orfs`}
                    onRowClick={(row) => selectOrf(doc.id, row.orf)}
                  />
                </div>
              )}
            </div>
          </div>

          {selected ? (
            <div class="bracket-box pv-card">
              <div class="bracket-inner" />
              <p class="pv-caption">
                <strong>{selected.id}</strong> ·{' '}
                {t('proteins.caption', {
                  frame: frameLabel(selected.frame),
                  aa: selected.lengthAa.toLocaleString(),
                  kda: (selected.weight / 1000).toFixed(1),
                  pI: selected.pI.toFixed(2),
                })}
              </p>
              <Translation protein={selected.orf.protein} />
              <HydropathyBlock
                protein={selected.orf.protein}
                window={settings.hydropathyWindow}
                exportName={`${record.name}-${selected.id}`}
              />
              <ProteinInspector
                title={selected.id}
                subtitle={t('proteins.subtitle', {
                  name: record.name,
                  frame: frameLabel(selected.frame),
                  start: selected.start.toLocaleString(),
                  end: selected.end.toLocaleString(),
                })}
                protein={selected.orf.protein}
                exportName={`${record.name}-${selected.id}`}
              />
            </div>
          ) : (
            rows.length > 0 && <p class="pv-note">{t('proteins.empty.select')}</p>
          )}
        </>
      )}
    </div>
  );
}
