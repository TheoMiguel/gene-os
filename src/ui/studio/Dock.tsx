import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { RestrictionScan } from '../../engine/restriction';
import { useAnalysis } from '../../state/analysis';
import type { SeqDocument } from '../../state/documents';
import { OVERLAY_KINDS, type OverlayKind, viewOf } from '../../state/view';
import { sfx } from '../actions';
import { t } from '../i18n';
import { selectionStats, selectionTranslation } from '../views/sequence/selection';
import { applySuggestion } from './apply';
import { rangeLabel, type Suggestion, suggestions } from './suggest';

/** Longest record the dock scans for enzymes on its own; beyond it the Digest tool runs the scan on demand. */
export const AUTO_SCAN_LIMIT = 1_000_000;

function Section({
  title,
  badge,
  children,
}: {
  readonly title: string;
  readonly badge?: string;
  readonly children: ComponentChildren;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section class={open ? 'dock-section' : 'dock-section closed'}>
      <button
        type="button"
        class="dock-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          sfx('click');
        }}
      >
        <span class="dock-caret" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
        <span class="dock-title">{title}</span>
        {badge && <span class="dock-badge">{badge}</span>}
      </button>
      {open && <div class="dock-body">{children}</div>}
    </section>
  );
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div class="dock-row">
      <span class="dock-label">{label}</span>
      <span class="dock-value">{value}</span>
    </div>
  );
}

/** Document facts and, while a region is selected, what that region is. */
function Inspector({ doc }: { readonly doc: SeqDocument }) {
  const { record } = doc;
  const view = viewOf(doc.id);
  const selection = view.selection.value;
  const protein = record.alphabet === 'protein';

  return (
    <Section title={t('studio.inspector')}>
      <Row label={t('studio.name')} value={record.name} />
      <Row
        label={t('studio.length')}
        value={
          protein
            ? t('align.what.residues', { length: record.seq.length.toLocaleString() })
            : t('doc.length', { length: record.seq.length.toLocaleString() })
        }
      />
      <Row
        label={t('studio.molecule')}
        value={`${t(`alphabet.${record.alphabet}`)}${protein ? '' : ` · ${t(`topology.${record.topology}`)}`}`}
      />
      <Row label={t('studio.features')} value={String(record.features.length)} />
      {selection ? <SelectionRows doc={doc} /> : <p class="dock-hint">{t('studio.noSelectionHint')}</p>}
    </Section>
  );
}

function SelectionRows({ doc }: { readonly doc: SeqDocument }) {
  const { record } = doc;
  const selection = viewOf(doc.id).selection.value;
  if (!selection) return null;
  const stats = selectionStats(record.seq, selection, record.alphabet);
  const peptide = selectionTranslation(record.seq, selection, record.alphabet);
  return (
    <>
      <div class="dock-divider" />
      <Row label={t('studio.selection')} value={rangeLabel(selection)} />
      <Row label={t('studio.selectionLength')} value={stats.length.toLocaleString()} />
      {stats.gc !== null && <Row label={t('studio.gc')} value={`${stats.gc.toFixed(1)} %`} />}
      {stats.tm !== null && <Row label={t('studio.tm')} value={`${stats.tm.toFixed(1)} °C`} />}
      {record.alphabet !== 'protein' && (
        <Row label={t('studio.strand')} value={selection.strand === -1 ? '3′ → 5′' : '5′ → 3′'} />
      )}
      {peptide && <p class="dock-peptide">{peptide.slice(0, 120)}</p>}
    </>
  );
}

/** Which overlay kinds the sequence viewer and the map paint, in the shape of an image editor's layer list. */
function Layers({ doc }: { readonly doc: SeqDocument }) {
  const view = viewOf(doc.id);
  const shown = view.overlays.value;
  const on = OVERLAY_KINDS.filter((kind) => shown[kind]).length;
  const toggle = (kind: OverlayKind) => {
    view.overlays.value = { ...shown, [kind]: !shown[kind] };
    sfx('click');
  };
  return (
    <Section title={t('studio.layers')} badge={`${on}/${OVERLAY_KINDS.length}`}>
      {OVERLAY_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          class={shown[kind] ? 'layer-row' : 'layer-row off'}
          aria-pressed={shown[kind]}
          onClick={() => toggle(kind)}
        >
          <span class="layer-eye" aria-hidden="true">
            {shown[kind] ? '◉' : '○'}
          </span>
          <span class={`layer-swatch layer-${kind}`} aria-hidden="true" />
          <span class="layer-name">{t(`studio.layer.${kind}`)}</span>
        </button>
      ))}
    </Section>
  );
}

function ActionList({ doc, list }: { readonly doc: SeqDocument; readonly list: readonly Suggestion[] }) {
  if (list.length === 0) return <p class="dock-hint">{t('studio.noSuggestions')}</p>;
  return (
    <>
      {list.map((suggestion) => (
        <button
          key={suggestion.id}
          type="button"
          class="action-card"
          onClick={() => {
            sfx('click');
            applySuggestion(doc, suggestion);
          }}
        >
          <span class="action-tool">{t(`tab.${suggestion.tool}`)}</span>
          <span class="action-title">{t(suggestion.titleKey, suggestion.titleParams)}</span>
          <span class="action-detail">{t(suggestion.detailKey, suggestion.detailParams)}</span>
        </button>
      ))}
    </>
  );
}

/** Proposals that need the enzyme scan; mounted only for records small enough to scan without being asked. */
function ScannedActions({ doc }: { readonly doc: SeqDocument }) {
  const state = useAnalysis(doc, 'restriction', {});
  const scan: RestrictionScan | null = state.status === 'ready' ? state.value : null;
  const view = viewOf(doc.id);
  const list = suggestions({ record: doc.record, selection: view.selection.value, scan });
  return <ActionList doc={doc} list={list} />;
}

function Actions({ doc }: { readonly doc: SeqDocument }) {
  const view = viewOf(doc.id);
  const selection = view.selection.value;
  const big = doc.record.seq.length > AUTO_SCAN_LIMIT;
  return (
    <Section title={t('studio.actions')} badge={selection ? t('studio.forSelection') : t('studio.forRecord')}>
      {big ? (
        <ActionList doc={doc} list={suggestions({ record: doc.record, selection, scan: null })} />
      ) : (
        <ScannedActions doc={doc} />
      )}
    </Section>
  );
}

/**
 * The right-hand dock: what the document and the selection are, what the workspace proposes doing with them,
 * and which overlays the canvas paints. It is the same for every tool, so the proposals are always in reach.
 */
export function Dock({ doc }: { readonly doc: SeqDocument }) {
  return (
    <aside class="dock" aria-label={t('studio.dockLabel')}>
      <Inspector doc={doc} />
      <Actions doc={doc} />
      <Layers doc={doc} />
    </aside>
  );
}
