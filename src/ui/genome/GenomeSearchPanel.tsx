import { type Signal, signal } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';
import { PCR_DEFAULTS } from '../../engine/pcr';
import { regionAround } from '../../genome/region';
import {
  type BindingHit,
  type GenomeIndex,
  type GenomeQuery,
  type GenomeSearchResult,
  type GenomeSequence,
  MAX_REGION_BASES,
  type MotifHit,
  type ProductHit,
} from '../../genome/types';
import type { GenomeDocument } from '../../state/documents';
import { type GenomeRuntime, openRegion, searchGenome } from '../../state/genomes';
import { genomeErrorKey, sfx } from '../actions';
import { t } from '../i18n';
import { Table, type TableColumn } from '../table';
import { ProgressLine, progressPercent } from './ProgressLine';

/** Hits kept per list; the totals still count every match. */
export const GENOME_MAX_HITS = 1000;
/** Bases shown on each side of a hit when it opens as a region. */
const HIT_FLANK = 500;

type SearchKind = GenomeQuery['kind'];

interface SearchForm {
  readonly kind: SearchKind;
  readonly motif: string;
  readonly forward: string;
  readonly reverse: string;
  readonly mismatches: number;
  readonly exact: number;
  readonly maxProduct: number;
}

const DEFAULT_FORM: SearchForm = {
  kind: 'motif',
  motif: '',
  forward: '',
  reverse: '',
  mismatches: PCR_DEFAULTS.maxMismatches,
  exact: PCR_DEFAULTS.exactThreePrime,
  maxProduct: PCR_DEFAULTS.maxProductLength,
};

const forms = new WeakMap<GenomeRuntime, Signal<SearchForm>>();
function formOf(runtime: GenomeRuntime): Signal<SearchForm> {
  let form = forms.get(runtime);
  if (!form) {
    form = signal(DEFAULT_FORM);
    forms.set(runtime, form);
  }
  return form;
}

function queryOf(form: SearchForm): GenomeQuery {
  return form.kind === 'motif'
    ? { kind: 'motif', pattern: form.motif, maxHits: GENOME_MAX_HITS }
    : {
        kind: 'primers',
        forward: form.forward,
        reverse: form.reverse,
        maxMismatches: form.mismatches,
        exactThreePrime: form.exact,
        maxProductLength: form.maxProduct,
        maxHits: GENOME_MAX_HITS,
      };
}

const grouped = (value: number) => value.toLocaleString();
const strandText = (strand: number) => (strand === 1 ? '+' : '-');

interface Located {
  readonly sequence: number;
  readonly start: number;
  readonly end: number;
}

function placeColumns<Row extends Located>(index: GenomeIndex): TableColumn<Row>[] {
  return [
    {
      id: 'sequence',
      header: t('genome.col.sequence'),
      width: 150,
      value: (r) => index.sequences[r.sequence]?.name ?? '',
    },
    {
      id: 'start',
      header: t('genome.col.start'),
      type: 'number',
      width: 120,
      value: (r) => r.start + 1,
      format: (v) => (typeof v === 'number' ? grouped(v) : ''),
    },
    {
      id: 'end',
      header: t('genome.col.end'),
      type: 'number',
      width: 120,
      value: (r) => r.end,
      format: (v) => (typeof v === 'number' ? grouped(v) : ''),
    },
  ];
}

const primerName = (role: 'forward' | 'reverse') => t(`genome.primer.${role}`);

function Results({
  result,
  index,
  seconds,
  onOpen,
}: {
  readonly result: GenomeSearchResult;
  readonly index: GenomeIndex;
  readonly seconds: number;
  readonly onOpen: (hit: Located) => void;
}) {
  const [list, setList] = useState<'products' | 'sites'>('products');
  const time = seconds.toFixed(1);
  if (result.kind === 'motif') {
    const { matches } = result;
    const columns: TableColumn<MotifHit>[] = [
      ...placeColumns<MotifHit>(index),
      { id: 'strand', header: t('genome.col.strand'), width: 70, value: (r) => strandText(r.strand) },
    ];
    return (
      <>
        <p class="genome-summary" role="status">
          {t('genome.search.motifSummary', { total: grouped(matches.total), seconds: time })}{' '}
          {matches.total > matches.hits.length &&
            t('genome.search.capped', { shown: grouped(matches.hits.length) })}
        </p>
        <p class="genome-note">{t('genome.search.openHint')}</p>
        <div class="genome-table">
          <Table
            label={t('genome.search.matches')}
            columns={columns}
            rows={matches.hits}
            exportName="motif-matches"
            onRowClick={onOpen}
          />
        </div>
      </>
    );
  }
  const { products, sites } = result;
  const verdict =
    products.total === 0
      ? t('genome.search.noProduct')
      : products.total === 1
        ? t('genome.search.specific')
        : t('genome.search.unspecific', { products: grouped(products.total) });
  const productColumns: TableColumn<ProductHit>[] = [
    ...placeColumns<ProductHit>(index),
    {
      id: 'size',
      header: t('genome.col.size'),
      type: 'number',
      width: 110,
      value: (r) => r.length,
      format: (v) => (typeof v === 'number' ? grouped(v) : ''),
    },
    {
      id: 'pair',
      header: t('genome.col.pair'),
      width: 170,
      value: (r) => `${primerName(r.forward)} + ${primerName(r.reverse)}`,
    },
  ];
  const siteColumns: TableColumn<BindingHit>[] = [
    ...placeColumns<BindingHit>(index),
    { id: 'primer', header: t('genome.col.primer'), width: 100, value: (r) => primerName(r.primer) },
    { id: 'strand', header: t('genome.col.strand'), width: 70, value: (r) => strandText(r.strand) },
    {
      id: 'mismatches',
      header: t('genome.col.mismatches'),
      type: 'number',
      width: 120,
      value: (r) => r.mismatches,
    },
  ];
  const capped = (total: number, shown: number) =>
    total > shown ? ` ${t('genome.search.capped', { shown: grouped(shown) })}` : '';
  return (
    <>
      <p class="genome-summary" role="status">
        {t('genome.search.primerSummary', {
          products: grouped(products.total),
          sites: grouped(sites.total),
          seconds: time,
        })}{' '}
        <strong>{verdict}</strong>
        {capped(
          list === 'products' ? products.total : sites.total,
          list === 'products' ? products.hits.length : sites.hits.length,
        )}
      </p>
      <div class="seg-group" role="radiogroup" aria-label={t('genome.search.title')}>
        {(['products', 'sites'] as const).map((which) => (
          <label key={which} class="seg-btn">
            <input
              type="radio"
              class="visually-hidden"
              name="genome-result-list"
              checked={list === which}
              onChange={() => setList(which)}
            />
            <span>
              {t(`genome.search.${which}`)} ({grouped(which === 'products' ? products.total : sites.total)})
            </span>
          </label>
        ))}
      </div>
      <p class="genome-note">{t('genome.search.openHint')}</p>
      <div class="genome-table">
        {list === 'products' ? (
          <Table
            label={t('genome.search.products')}
            columns={productColumns}
            rows={products.hits}
            exportName="pcr-products"
            onRowClick={onOpen}
          />
        ) : (
          <Table
            label={t('genome.search.sites')}
            columns={siteColumns}
            rows={sites.hits}
            exportName="primer-sites"
            onRowClick={onOpen}
          />
        )}
      </div>
    </>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
}) {
  return (
    <label class="genome-field narrow">
      <span class="field-label">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onInput={(e) => {
          const next = Number(e.currentTarget.value);
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, Math.round(next))));
        }}
      />
    </label>
  );
}

/** The whole-genome search: a motif, or a primer pair with its products, streamed through the file in a worker. */
export function GenomeSearchPanel({
  doc,
  index,
  runtime,
}: {
  readonly doc: GenomeDocument;
  readonly index: GenomeIndex;
  readonly runtime: GenomeRuntime;
}) {
  const formSignal = formOf(runtime);
  const form = formSignal.value;
  const state = runtime.search.value;
  const connected = runtime.file.value !== null;
  const update = (patch: Partial<SearchForm>) => {
    formSignal.value = { ...formSignal.peek(), ...patch };
  };
  const ready =
    form.kind === 'motif'
      ? form.motif.trim() !== ''
      : form.forward.trim() !== '' && form.reverse.trim() !== '';
  const submit = (event: Event) => {
    event.preventDefault();
    if (!ready) return;
    sfx('click');
    searchGenome(doc, queryOf(form));
  };
  const open = useMemo(
    () => (hit: Located) => {
      const entry = index.sequences[hit.sequence] as GenomeSequence;
      openRegion(doc, regionAround(entry, hit.sequence, hit.start, hit.end, HIT_FLANK, MAX_REGION_BASES));
    },
    [doc, index],
  );
  const id = (field: string) => `${doc.id}-search-${field}`;
  return (
    <section class="bracket-box genome-card genome-search" aria-labelledby={id('title')}>
      <div class="bracket-inner" />
      <h2 class="genome-card-title" id={id('title')}>
        {t('genome.search.title')}
      </h2>
      <form class="genome-search-form" onSubmit={submit}>
        <fieldset class="settings-field">
          <legend class="field-label">{t('genome.search.kind')}</legend>
          <div class="seg-group">
            {(['motif', 'primers'] as const).map((kind) => (
              <label key={kind} class="seg-btn">
                <input
                  type="radio"
                  class="visually-hidden"
                  name={id('kind')}
                  checked={form.kind === kind}
                  onChange={() => update({ kind })}
                />
                <span>{t(`genome.search.kind.${kind}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {form.kind === 'motif' ? (
          <div class="genome-row">
            <label class="genome-field wide">
              <span class="field-label">{t('genome.search.motif')}</span>
              <input
                type="text"
                value={form.motif}
                spellcheck={false}
                autocomplete="off"
                placeholder="GAATTC"
                onInput={(e) => update({ motif: e.currentTarget.value })}
              />
            </label>
          </div>
        ) : (
          <div class="genome-row">
            <label class="genome-field wide">
              <span class="field-label">{t('genome.search.forward')}</span>
              <input
                type="text"
                value={form.forward}
                spellcheck={false}
                autocomplete="off"
                onInput={(e) => update({ forward: e.currentTarget.value })}
              />
            </label>
            <label class="genome-field wide">
              <span class="field-label">{t('genome.search.reverse')}</span>
              <input
                type="text"
                value={form.reverse}
                spellcheck={false}
                autocomplete="off"
                onInput={(e) => update({ reverse: e.currentTarget.value })}
              />
            </label>
            <NumberField
              label={t('genome.search.mismatches')}
              value={form.mismatches}
              min={0}
              max={10}
              onChange={(mismatches) => update({ mismatches })}
            />
            <NumberField
              label={t('genome.search.exact')}
              value={form.exact}
              min={1}
              max={20}
              onChange={(exact) => update({ exact })}
            />
            <NumberField
              label={t('genome.search.maxProduct')}
              value={form.maxProduct}
              min={50}
              max={1_000_000}
              onChange={(maxProduct) => update({ maxProduct })}
            />
          </div>
        )}
        <div class="genome-actions">
          <button
            type="submit"
            class="primary-btn"
            disabled={!connected || !ready || state.status === 'running'}
          >
            {t('genome.search.run')}
          </button>
        </div>
      </form>
      {state.status === 'running' && (
        <ProgressLine
          progress={state.progress}
          label={t('genome.search.progress', { percent: progressPercent(state.progress) })}
          onCancel={state.cancel}
        />
      )}
      {state.status === 'failed' && (
        <p class="form-error" role="alert">
          {t(genomeErrorKey(state.error))}
        </p>
      )}
      {state.status === 'done' && (
        <Results result={state.result} index={index} seconds={state.seconds} onOpen={open} />
      )}
    </section>
  );
}
