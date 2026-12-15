import { type Signal, signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { formatBytes, percent } from '../../genome/format';
import { checkRegion } from '../../genome/region';
import {
  GC_BIN_EMPTY,
  GC_BIN_SCALE,
  type GenomeIndex,
  type GenomeSequence,
  MAX_REGION_BASES,
} from '../../genome/types';
import type { GenomeDocument } from '../../state/documents';
import {
  type ConnectResult,
  cancelIndexing,
  connectFile,
  type GenomeRuntime,
  openRegion,
  reconnectWithHandle,
  runtimeOf,
} from '../../state/genomes';
import { genomeErrorKey, sfx } from '../actions';
import { pickSequenceFiles } from '../filePicker';
import { docTabId, WORKSPACE_PANEL_ID } from '../Header';
import { type MessageKey, t } from '../i18n';
import { Table, type TableColumn } from '../table';
import { GenomeSearchPanel } from './GenomeSearchPanel';
import { ProgressLine, progressPercent as ratio } from './ProgressLine';
import './genome.css';

const grouped = (value: number) => value.toLocaleString();
function Card({
  title,
  children,
  class: extra,
}: {
  title: string;
  children: ComponentChildren;
  class?: string;
}) {
  return (
    <section class={`bracket-box genome-card ${extra ?? ''}`}>
      <div class="bracket-inner" />
      <h2 class="genome-card-title">{title}</h2>
      {children}
    </section>
  );
}

/** What the region form and the chosen sequence hold; it outlives a tab switch. */
interface RegionForm {
  readonly name: string;
  readonly start: string;
  readonly end: string;
}

const regionForms = new WeakMap<GenomeRuntime, Signal<RegionForm>>();
function regionFormOf(runtime: GenomeRuntime, index: GenomeIndex): Signal<RegionForm> {
  let form = regionForms.get(runtime);
  if (!form) {
    const first = index.sequences[0];
    form = signal(first ? formFor(first) : { name: '', start: '1', end: '1' });
    regionForms.set(runtime, form);
  }
  return form;
}

/** A first region on a sequence: its start, up to 100 kb. */
const formFor = (entry: GenomeSequence): RegionForm => ({
  name: entry.name,
  start: '1',
  end: grouped(Math.max(1, Math.min(entry.length, 100_000))),
});

function Totals({ index }: { readonly index: GenomeIndex }) {
  const { totals } = index;
  const acgt = totals.length - totals.n;
  const cards: [MessageKey, string, string][] = [
    ['genome.totals.sequences', grouped(totals.sequences), ''],
    ['genome.totals.length', `${grouped(totals.length)} bp`, ''],
    ['genome.totals.gc', `${percent(totals.gc, acgt)}%`, ''],
    ['genome.totals.n', `${percent(totals.n, totals.length)}%`, `${grouped(totals.n)} bp`],
    [
      'genome.totals.masked',
      `${percent(totals.softMasked, totals.length)}%`,
      `${grouped(totals.softMasked)} bp`,
    ],
  ];
  return (
    <div class="genome-totals">
      {cards.map(([key, value, sub]) => (
        <div key={key} class="bracket-box genome-kpi">
          <div class="bracket-inner" />
          <div class="genome-kpi-title">{t(key)}</div>
          <div class="genome-kpi-value">{value}</div>
          <div class="genome-kpi-sub">{sub}</div>
        </div>
      ))}
    </div>
  );
}

const oneDecimal = (value: unknown) => (typeof value === 'number' ? value.toFixed(1) : '–');

interface SequenceRow {
  readonly index: number;
  readonly entry: GenomeSequence;
}

function SequenceTable({
  index,
  selected,
  onSelect,
}: {
  readonly index: GenomeIndex;
  readonly selected: number;
  readonly onSelect: (sequence: number) => void;
}) {
  const rows = useMemo(() => index.sequences.map((entry, i) => ({ index: i, entry })), [index]);
  const highlighted = useMemo(() => new Set(selected >= 0 ? [selected] : []), [selected]);
  const columns: TableColumn<SequenceRow>[] = [
    { id: 'name', header: t('genome.col.name'), width: 170, value: (r) => r.entry.name },
    {
      id: 'length',
      header: t('genome.col.length'),
      type: 'number',
      width: 130,
      value: (r) => r.entry.length,
      format: (v) => (typeof v === 'number' ? v.toLocaleString() : ''),
    },
    {
      id: 'gc',
      header: t('genome.col.gc'),
      type: 'number',
      width: 80,
      value: (r) => Number(percent(r.entry.gc, r.entry.length - r.entry.n)) || null,
      format: oneDecimal,
    },
    {
      id: 'n',
      header: t('genome.col.n'),
      type: 'number',
      width: 80,
      value: (r) => Number(percent(r.entry.n, r.entry.length)) || 0,
      format: oneDecimal,
    },
    {
      id: 'masked',
      header: t('genome.col.masked'),
      type: 'number',
      width: 100,
      value: (r) => Number(percent(r.entry.softMasked, r.entry.length)) || 0,
      format: oneDecimal,
    },
    {
      id: 'lines',
      header: t('genome.col.lines'),
      width: 90,
      value: (r) => t(r.entry.regular ? 'genome.lines.regular' : 'genome.lines.irregular'),
    },
    { id: 'description', header: t('genome.col.description'), width: 320, value: (r) => r.entry.description },
  ];
  return (
    <div class="genome-table">
      <Table
        label={t('genome.table.label')}
        columns={columns}
        rows={rows}
        exportName="sequences"
        highlighted={highlighted}
        onRowClick={(row) => onSelect(row.index)}
      />
    </div>
  );
}

/** How many sequences the GC overview draws, besides the chosen one. */
const GC_OVERVIEW_ROWS = 24;

function gcColor(value: number): string {
  // 30% GC and below is dim, 60% and above is full accent.
  const gc = value / GC_BIN_SCALE;
  const strength = Math.min(1, Math.max(0, (gc - 0.3) / 0.3));
  return `rgba(var(--accent-rgb), ${(0.15 + 0.85 * strength).toFixed(2)})`;
}

function GcStrip({ entry, width }: { readonly entry: GenomeSequence; readonly width: number }) {
  const bins = entry.gcBins;
  const step = 100 / Math.max(1, bins.length);
  return (
    <svg class="gc-strip" viewBox="0 0 100 10" preserveAspectRatio="none" style={{ width: `${width}%` }}>
      <title>{entry.name}</title>
      {[...bins].map((value, i) =>
        value === GC_BIN_EMPTY ? null : (
          <rect key={i} x={i * step} y={0} width={step + 0.05} height={10} style={{ fill: gcColor(value) }} />
        ),
      )}
    </svg>
  );
}

function GcOverview({
  index,
  selected,
  onSelect,
}: {
  readonly index: GenomeIndex;
  readonly selected: number;
  readonly onSelect: (sequence: number) => void;
}) {
  const rows = useMemo(() => {
    const order = index.sequences
      .map((_, i) => i)
      .sort((a, b) => {
        const left = index.sequences[a] as GenomeSequence;
        const right = index.sequences[b] as GenomeSequence;
        return right.length - left.length;
      });
    return order.slice(0, GC_OVERVIEW_ROWS);
  }, [index]);
  // The chosen sequence leads when it is not among the longest, so it is in view.
  const shown = rows.includes(selected) || selected < 0 ? rows : [selected, ...rows];
  const longest = Math.max(1, ...shown.map((i) => (index.sequences[i] as GenomeSequence).length));
  return (
    <div class="gc-overview">
      <p class="genome-note">{t('genome.gc.note', { count: rows.length })}</p>
      <div class="gc-rows">
        {shown.map((i) => {
          const entry = index.sequences[i] as GenomeSequence;
          return (
            <button
              key={i}
              type="button"
              class={i === selected ? 'gc-row active' : 'gc-row'}
              aria-pressed={i === selected}
              aria-label={t('genome.gc.row', {
                name: entry.name,
                length: grouped(entry.length),
                gc: percent(entry.gc, entry.length - entry.n),
              })}
              onClick={() => onSelect(i)}
            >
              <span class="gc-name">{entry.name}</span>
              <span class="gc-track" aria-hidden="true">
                <GcStrip entry={entry} width={Math.max(0.5, (100 * entry.length) / longest)} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const REGION_ERRORS = {
  unknown: 'genome.region.unknown',
  invalid: 'genome.region.invalid',
  tooLong: 'genome.region.tooLong',
} as const;

function RegionPicker({
  doc,
  index,
  runtime,
  form,
  names,
}: {
  readonly doc: GenomeDocument;
  readonly index: GenomeIndex;
  readonly runtime: GenomeRuntime;
  readonly form: Signal<RegionForm>;
  readonly names: ReadonlyMap<string, number>;
}) {
  const [touched, setTouched] = useState(false);
  const value = form.value;
  const check = checkRegion(index.sequences, names, value.name, value.start, value.end, MAX_REGION_BASES);
  const entry = index.sequences[names.get(value.name.trim()) ?? -1];
  const reading = runtime.region.value;
  const failed = runtime.regionError.value;
  const connected = runtime.file.value !== null;
  const max = grouped(MAX_REGION_BASES);
  const update = (patch: Partial<RegionForm>) => {
    form.value = { ...form.peek(), ...patch };
  };
  const submit = (event: Event) => {
    event.preventDefault();
    setTouched(true);
    if (!check.ok) {
      sfx('error');
      return;
    }
    sfx('click');
    openRegion(doc, check.region);
  };
  const listId = `${doc.id}-sequence-names`;
  return (
    <form class="region-form" onSubmit={submit} noValidate>
      <div class="region-fields">
        <label class="genome-field region-name">
          <span class="field-label">{t('genome.region.sequence')}</span>
          <input
            type="text"
            list={listId}
            value={value.name}
            spellcheck={false}
            autocomplete="off"
            aria-invalid={touched && !check.ok && check.error === 'unknown'}
            onInput={(e) => update({ name: e.currentTarget.value })}
          />
        </label>
        <datalist id={listId}>
          {index.sequences.map((s) => (
            <option key={s.name} value={s.name} />
          ))}
        </datalist>
        <label class="genome-field">
          <span class="field-label">{t('genome.region.start')}</span>
          <input
            type="text"
            inputMode="numeric"
            value={value.start}
            aria-invalid={touched && !check.ok && check.error !== 'unknown'}
            onInput={(e) => update({ start: e.currentTarget.value })}
          />
        </label>
        <label class="genome-field">
          <span class="field-label">{t('genome.region.end')}</span>
          <input
            type="text"
            inputMode="numeric"
            value={value.end}
            aria-invalid={touched && !check.ok && check.error !== 'unknown'}
            onInput={(e) => update({ end: e.currentTarget.value })}
          />
        </label>
        <button type="submit" class="primary-btn" disabled={!connected || reading !== null}>
          {t('genome.region.open')}
        </button>
      </div>
      <p class="genome-note">{t('genome.region.hint', { max })}</p>
      {index.compression === 'gzip' && <p class="genome-note">{t('genome.region.gzipNote')}</p>}
      {touched && !check.ok && (
        <p class="form-error" role="alert">
          {t(REGION_ERRORS[check.error], { max, length: grouped(entry?.length ?? 0) })}
        </p>
      )}
      {failed && (
        <p class="form-error" role="alert">
          {t(genomeErrorKey(failed))}
        </p>
      )}
      {reading && (
        <ProgressLine
          progress={reading.progress}
          label={t('genome.region.reading', { percent: ratio(reading.progress) })}
          onCancel={reading.cancel}
        />
      )}
    </form>
  );
}

const CONNECT_MESSAGES: Readonly<Record<Exclude<ConnectResult, 'connected'>, MessageKey>> = {
  mismatch: 'genome.connect.mismatch',
  denied: 'genome.connect.denied',
  failed: 'genome.connect.failed',
};

function ConnectCard({ doc }: { readonly doc: GenomeDocument }) {
  const [result, setResult] = useState<ConnectResult | null>(null);
  const params = { name: doc.file.name, size: formatBytes(doc.file.size) };
  const finish = (outcome: ConnectResult) => {
    setResult(outcome);
    sfx(outcome === 'connected' ? 'loaded' : 'error');
  };
  const select = async () => {
    const [picked] = await pickSequenceFiles(t('newSeq.fileTypes'), false);
    if (picked) finish(connectFile(doc, picked.file));
  };
  return (
    <section class="bracket-box genome-card genome-connect" aria-labelledby={`${doc.id}-connect`}>
      <div class="bracket-inner" />
      <h2 class="genome-card-title" id={`${doc.id}-connect`}>
        {t('genome.connect.title')}
      </h2>
      <p class="genome-note">{t('genome.connect.body', params)}</p>
      <div class="genome-actions">
        {doc.handle && (
          <button
            type="button"
            class="primary-btn"
            onClick={async () => finish(await reconnectWithHandle(doc))}
          >
            {t('genome.connect.reconnect')}
          </button>
        )}
        <button type="button" class={doc.handle ? 'secondary' : 'primary-btn'} onClick={() => void select()}>
          {t('genome.connect.select')}
        </button>
      </div>
      {result && result !== 'connected' && (
        <p class="form-error" role="alert">
          {t(CONNECT_MESSAGES[result], params)}
        </p>
      )}
    </section>
  );
}

function IndexedGenome({ doc, index }: { readonly doc: GenomeDocument; readonly index: GenomeIndex }) {
  const runtime = runtimeOf(doc.id);
  const form = regionFormOf(runtime, index);
  const names = useMemo(() => new Map(index.sequences.map((s, i) => [s.name, i])), [index]);
  const selected = names.get(form.value.name.trim()) ?? -1;
  const select = (sequence: number) => {
    const entry = index.sequences[sequence];
    if (entry) form.value = formFor(entry);
  };
  const connected = runtime.file.value !== null;
  return (
    <div class="genome-body">
      <Totals index={index} />
      {!connected && <ConnectCard doc={doc} />}
      <div class="genome-columns">
        <Card title={t('genome.region.title')}>
          <RegionPicker doc={doc} index={index} runtime={runtime} form={form} names={names} />
        </Card>
        <Card title={t('genome.gc.title')}>
          <GcOverview index={index} selected={selected} onSelect={select} />
        </Card>
      </div>
      <Card title={t('genome.table.title')} class="genome-sequences">
        <p class="genome-note">{t('genome.table.hint')}</p>
        <SequenceTable index={index} selected={selected} onSelect={select} />
      </Card>
      <GenomeSearchPanel doc={doc} index={index} runtime={runtime} />
    </div>
  );
}

/** A genome tab: the index of a large FASTA file, its regions and a whole-genome search. */
export function GenomeView({ doc }: { readonly doc: GenomeDocument }) {
  const runtime = runtimeOf(doc.id);
  const indexing = runtime.indexing.value;
  const compression = doc.index ? t(`genome.compression.${doc.index.compression}`) : null;
  return (
    <div
      class="doc-view genome-view"
      role="tabpanel"
      id={WORKSPACE_PANEL_ID}
      aria-labelledby={docTabId(doc.id)}
    >
      <div class="doc-head">
        <h1 class="doc-title">{doc.file.name}</h1>
        <span class="doc-meta">
          {[t('genome.kind'), formatBytes(doc.file.size), compression].filter(Boolean).join(' · ')}
        </span>
      </div>
      {doc.index ? (
        <IndexedGenome doc={doc} index={doc.index} />
      ) : (
        <section class="bracket-box genome-card">
          <div class="bracket-inner" />
          {indexing && (
            <ProgressLine
              progress={indexing.progress}
              label={t('genome.indexing', {
                percent: ratio(indexing.progress),
                size: formatBytes(doc.file.size),
              })}
              onCancel={() => cancelIndexing(doc.id)}
            />
          )}
          <p class="genome-note">{t('genome.indexingNote')}</p>
        </section>
      )}
    </div>
  );
}
