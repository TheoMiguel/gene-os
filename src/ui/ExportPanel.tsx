import { useState } from 'preact/hooks';
import { canWrite } from '../formats';
import type { WritableFormat } from '../formats/types';
import {
  type AnalysisTable,
  analysisJson,
  analysisTables,
  type CopyKind,
  copyTextOf,
  sliceRecord,
} from '../project/export';
import { openProjectFile, pickProjectFile, saveProject } from '../project/file';
import { projectName } from '../project/snapshot';
import { type SeqDocument, workspace } from '../state/documents';
import { viewOf } from '../state/view';
import { notice, sfx } from './actions';
import { copyText } from './export/clipboard';
import { downloadText, safeFileName } from './export/download';
import { reportCopy, reportSave } from './export/feedback';
import { downloadSequence } from './export/sequence';
import { downloadPng, downloadSvg } from './export/svg';
import { TABLE_FORMATS, type TableFormat } from './export/tabular';
import { type MessageKey, t } from './i18n';
import { ViewTiles } from './studio/tiles/ViewTiles';
import './ExportPanel.css';
import './viz/viz.css';

const SEQUENCE_FORMATS: readonly WritableFormat[] = ['genbank', 'fasta', 'embl', 'snapgene', 'raw'];
const TABLE_IDS = ['features', 'composition', 'restriction', 'orfs'] as const;
const FORMATS = Object.keys(TABLE_FORMATS) as TableFormat[];

interface Picture {
  readonly name: string;
  readonly svg: SVGSVGElement;
}

/** The charts and maps on the canvas right now: every `<svg>` that carries a chart or an export name. */
function picturesOnScreen(): Picture[] {
  const found = document.querySelectorAll<SVGSVGElement>(
    '.studio-body svg.chart-svg, .studio-body svg[data-export-name]',
  );
  return [...found].map((svg, index) => ({
    svg,
    name:
      svg.dataset.exportName ??
      svg.closest('.chart')?.getAttribute('aria-label') ??
      `${t('export.group.images')} ${index + 1}`,
  }));
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'image';

function openResultKey(reason: string): MessageKey {
  const key = `project.${reason === 'notJson' ? 'notProject' : reason}` as MessageKey;
  return key;
}

export function ExportPanel({ doc, onCompare }: { doc: SeqDocument | null; onCompare: () => void }) {
  const [tableIds, setTableIds] = useState<readonly (typeof TABLE_IDS)[number][]>(['features']);
  const [working, setWorking] = useState(false);
  const [pictures] = useState(picturesOnScreen);
  const selection = doc ? viewOf(doc.id).selection.value : null;
  const [scope, setScope] = useState<'document' | 'selection'>('document');
  const useSelection = scope === 'selection' && selection !== null;

  const saveSequence = async (format: WritableFormat) => {
    if (!doc) return;
    const record = useSelection && selection ? sliceRecord(doc.record, selection) : doc.record;
    reportSave(await downloadSequence(record, format));
  };

  const copy = async (kind: CopyKind, fromSelection: boolean, what: string) => {
    if (!doc) return;
    const seq =
      fromSelection && selection ? doc.record.seq.slice(selection.start, selection.end) : doc.record.seq;
    reportCopy(await copyText(copyTextOf(doc.record, seq, kind)), what);
  };

  const withTables = async (use: (tables: AnalysisTable[]) => Promise<void>) => {
    if (!doc) return;
    setWorking(true);
    try {
      await use(await analysisTables(doc));
    } catch {
      notice.value = { key: 'export.analysis.failed', tone: 'error' };
    } finally {
      setWorking(false);
    }
  };

  /**
   * Writes every table the user ticked. JSON keeps them together in one file, as the analysis of the whole
   * document; CSV and TSV hold one table each, so they come as one file per table.
   */
  const saveTables = (format: TableFormat) =>
    withTables(async (all) => {
      if (!doc) return;
      const picked = all.filter((table) => tableIds.includes(table.id as (typeof TABLE_IDS)[number]));
      if (picked.length === 0) return;
      const stem = safeFileName(doc.record.name);
      if (format === 'json') {
        const one = picked.length === 1 ? picked[0] : null;
        reportSave(
          await downloadText(
            analysisJson(doc.record, picked),
            `${stem}-${one ? one.id : 'analysis'}.json`,
            'application/json',
          ),
        );
        return;
      }
      for (const table of picked) {
        reportSave(
          await downloadText(
            table.serialize(format),
            `${stem}-${table.id}.${TABLE_FORMATS[format].extension}`,
            TABLE_FORMATS[format].mimeType,
          ),
        );
      }
    });

  const openProject = async () => {
    const file = await pickProjectFile(t('export.project.typeLabel'));
    if (!file) return;
    const result = await openProjectFile(file);
    notice.value = result.ok
      ? { key: result.skipped > 0 ? 'project.openedSkipped' : 'project.opened', tone: 'info' }
      : { key: openResultKey(result.reason), tone: 'error' };
    sfx(result.ok ? 'loaded' : 'error');
  };

  const nucleotide = doc?.record.alphabet !== 'protein';
  const button = (label: string, onClick: () => void, disabled = false, title?: string) => (
    <button type="button" class="export-button" disabled={disabled} title={title} onClick={onClick}>
      {label}
    </button>
  );
  /** An image button: the format on the face of it, the whole action as its accessible name. */
  const imageButton = (label: string, name: string, onClick: () => void) => (
    <button type="button" class="export-button" aria-label={name} onClick={onClick}>
      {label}
    </button>
  );

  const sequenceGroup = doc && (
    <div class="export-group">
      {selection && (
        <div class="seg-group" role="radiogroup">
          {(['document', 'selection'] as const).map((option) => (
            <label key={option} class="seg-btn">
              <input
                type="radio"
                class="visually-hidden"
                name="export-scope"
                checked={scope === option}
                onChange={() => setScope(option)}
              />
              <span>
                {option === 'document'
                  ? t('export.scope.document')
                  : t('export.scope.selection', { start: selection.start + 1, end: selection.end })}
              </span>
            </label>
          ))}
        </div>
      )}
      <div class="export-row">
        {SEQUENCE_FORMATS.map((format) =>
          button(
            t(`export.fmt.${format}`),
            () => void saveSequence(format),
            !canWrite(doc.record, format),
            canWrite(doc.record, format) ? undefined : t('export.fmt.disabled'),
          ),
        )}
      </div>
    </div>
  );

  const copyGroup = (
    <div class="export-group">
      {/* One row: the copies are a single list of choices, and wrap only when the window is too narrow. */}
      <div class="export-row">
        {button(t('export.copy.sequence'), () => void copy('sequence', false, t('copy.subject.sequence')))}
        {button(
          t('export.copy.reverseComplement'),
          () => void copy('reverseComplement', false, t('copy.subject.reverseComplement')),
          !nucleotide,
        )}
        {button(
          t('export.copy.translation'),
          () => void copy('translation', false, t('copy.subject.translation')),
          !nucleotide,
        )}
        {selection &&
          button(t('export.copy.selection'), () => void copy('sequence', true, t('copy.subject.selection')))}
        {selection &&
          button(
            t('export.copy.selectionReverseComplement'),
            () => void copy('reverseComplement', true, t('copy.subject.selectionReverse')),
            !nucleotide,
          )}
      </div>
    </div>
  );

  const analysisGroup = (
    <div class="export-group">
      {/* A button per table, several at a time: the format then writes whatever is ticked, so the old
          dropdown and its separate "all tables" button are one choice instead of two. */}
      <fieldset class="export-tables">
        <legend class="visually-hidden">{t('export.analysis.table')}</legend>
        {TABLE_IDS.filter((id) => nucleotide || id === 'features' || id === 'composition').map((id) => {
          const on = tableIds.includes(id);
          return (
            <label key={id} class={on ? 'seg-btn toggle-btn on' : 'seg-btn toggle-btn'}>
              <input
                type="checkbox"
                class="visually-hidden"
                checked={on}
                onChange={(event) =>
                  setTableIds((current) =>
                    event.currentTarget.checked
                      ? [...current.filter((one) => one !== id), id]
                      : current.filter((one) => one !== id),
                  )
                }
              />
              <span>{t(`export.table.${id}`)}</span>
            </label>
          );
        })}
      </fieldset>
      <div class="export-row">
        {FORMATS.map((format) =>
          button(
            format.toUpperCase(),
            () => void saveTables(format),
            working || tableIds.length === 0,
            tableIds.length === 0 ? t('export.analysis.none') : undefined,
          ),
        )}
      </div>
      {working && <p class="export-hint">{t('export.analysis.working')}</p>}
    </div>
  );

  const imagesGroup = (
    <div class="export-group">
      {pictures.length === 0 && <p class="export-hint">{t('export.images.none')}</p>}
      {pictures.map((picture) => (
        <div key={picture.name} class="export-image">
          <span>{picture.name}</span>
          <span class="export-buttons">
            {/* The row already names the picture, so the buttons name only the format. */}
            {imageButton(t('export.svgShort'), t('export.svg'), () => {
              void downloadSvg(picture.svg, slug(picture.name)).then(reportSave);
            })}
            {imageButton(t('export.pngShort'), t('export.png'), () => {
              void downloadPng(picture.svg, slug(picture.name)).then(reportSave);
            })}
          </span>
        </div>
      ))}
    </div>
  );

  const projectGroup = (
    <div class="export-group">
      <label class="field-label" for="export-project-name">
        {t('export.project.name')}
      </label>
      <div class="export-row">
        <input
          id="export-project-name"
          type="text"
          value={projectName.value}
          autocomplete="off"
          onInput={(event) => {
            projectName.value = event.currentTarget.value;
          }}
        />
      </div>
      <div class="export-row">
        {button(
          t('export.project.save'),
          () => void saveProject().then(reportSave),
          workspace.sequences.value.length === 0,
        )}
        {button(t('export.project.open'), () => void openProject())}
      </div>
    </div>
  );

  const reportGroup = (
    <div class="export-group">
      <div class="export-row">
        {button(t('export.report.open'), onCompare, workspace.sequences.value.length < 2)}
      </div>
    </div>
  );

  const tiles = [
    ...(doc
      ? [
          { id: 'sequence', title: t('export.group.sequence'), children: sequenceGroup },
          { id: 'copy', title: t('export.group.copy'), children: copyGroup },
          { id: 'analysis', title: t('export.group.analysis'), children: analysisGroup },
          { id: 'images', title: t('export.group.images'), children: imagesGroup },
        ]
      : []),
    { id: 'project', title: t('export.group.project'), children: projectGroup },
    { id: 'report', title: t('export.group.report'), children: reportGroup },
  ];

  return (
    <section class="export-panel" aria-label={t('export.menuLabel')}>
      <div class="export-doc-name">{doc ? doc.record.name : t('export.noDocument')}</div>
      <ViewTiles docId={doc ? doc.id : 'no-document'} tool="export" tiles={tiles} />
    </section>
  );
}
