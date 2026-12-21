import { useMemo, useState } from 'preact/hooks';
import { GENETIC_CODES } from '../../../engine/translate';
import { useAnalysis } from '../../../state/analysis';
import type { SeqDocument } from '../../../state/documents';
import { settings as appSettings, useAdvanced } from '../../../state/settings';
import { viewOf } from '../../../state/view';
import { t } from '../../i18n';
import { ViewTiles } from '../../studio/tiles/ViewTiles';
import { Table, type TableColumn, tableWidth } from '../../table';
import { SegmentedField, SelectField } from './controls';
import { OrfMap } from './OrfMap';
import { OrfParams } from './OrfParams';
import { frameLabel, type OrfRow, orfRows } from './orfRows';
import { type OrfSettings, orfSessionOf, resolveSelectedOrf, scanParams, selectOrf } from './orfSession';
import { HydropathyBlock, ProteinHeader, ProteinInspector, Translation } from './ProteinDetail';
import { SixFrame } from './SixFrame';

type Mode = 'orfs' | 'frames';

const grouped = (value: unknown) => Number(value).toLocaleString();

/**
 * Room for a coordinate in this sequence: the longest one it can have, grouped, in tabular figures, with the
 * cell's inset and a sort arrow's worth to spare. A plasmid's coordinates and a genome's take different room.
 */
const coordinateWidth = (seqLength: number) =>
  Math.max(64, Math.ceil(seqLength.toLocaleString().length * 7.6) + 28);

function useColumns(seqLength: number): readonly TableColumn<OrfRow>[] {
  const language = appSettings.value.language;
  const coordinate = coordinateWidth(seqLength);
  // Only what picks an ORF out of the list: everything about the protein itself is in the summary below.
  // Every column is wide enough for the longest value it can hold, so the list is read whole, never as
  // "ORF…" or "10,1…".
  return useMemo(
    () => [
      { id: 'id', header: t('proteins.col.id'), value: (row) => row.id, width: 76 },
      { id: 'frame', header: t('proteins.col.frame'), value: (row) => frameLabel(row.frame), width: 66 },
      {
        id: 'start',
        header: t('proteins.col.start'),
        type: 'number',
        value: (row) => row.start,
        format: grouped,
        width: coordinate,
      },
      {
        id: 'end',
        header: t('proteins.col.end'),
        type: 'number',
        value: (row) => row.end,
        format: grouped,
        width: coordinate,
      },
      {
        id: 'startCodon',
        header: t('proteins.col.startCodon'),
        value: (row) => row.orf.startCodon,
        width: 70,
      },
      {
        id: 'stopCodon',
        header: t('proteins.col.stopCodon'),
        value: (row) => row.orf.stopCodon ?? '',
        width: 70,
      },
    ],
    [language, coordinate],
  );
}

/** The Proteins view of a DNA or RNA record: ORF search, map, table and the selected ORF's protein. */
export function OrfsView({ doc }: { readonly doc: SeqDocument }) {
  const advanced = useAdvanced();
  const session = orfSessionOf(doc.id);
  const settings = session.settings.value;
  const view = viewOf(doc.id);
  const columns = useColumns(doc.record.seq.length);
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
          {/* The map and the list it picks from are windows side by side: fold or stretch either one. */}
          <ViewTiles
            docId={doc.id}
            tool="proteins"
            direction="columns"
            tiles={[
              {
                id: 'map',
                title: t('proteins.stage.dna'),
                children: (
                  <OrfMap
                    rows={rows}
                    seqLength={record.seq.length}
                    features={record.features}
                    selected={selected}
                    onSelect={(row) => selectOrf(doc.id, row.orf)}
                    exportName={`${record.name}-orf-map`}
                  />
                ),
              },
              {
                id: 'list',
                title: t('proteins.stage.list'),
                // The list is as wide as its columns and keeps that width: a narrower window shrinks the map
                // beside it, which redraws to any width, rather than cutting the coordinates short.
                width: tableWidth(columns),
                children:
                  rows.length === 0 ? (
                    <p class="pv-status">{t('proteins.empty.hint', { count: settings.minCodons })}</p>
                  ) : (
                    // The table takes the room its window has and stops at its last row: three ORFs leave
                    // no field of nothing, and sixty-seven fill the window rather than stopping short.
                    <div class="pv-table">
                      <Table
                        label={t('proteins.table.label')}
                        columns={columns}
                        rows={rows}
                        exportName={`${record.name}-orfs`}
                        onRowClick={(row) => selectOrf(doc.id, row.orf)}
                      />
                    </div>
                  ),
              },
            ]}
          />

          {selected ? (
            <div class="bracket-box pv-card pv-detail-card">
              <div class="bracket-inner" />
              {/* The head belongs above the peptide its Copy button copies, not under the charts. */}
              <ProteinHeader
                title={selected.id}
                subtitle={t('proteins.subtitle', {
                  name: record.name,
                  frame: frameLabel(selected.frame),
                  start: selected.start.toLocaleString(),
                  end: selected.end.toLocaleString(),
                })}
                protein={selected.orf.protein}
              />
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
                header={false}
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
