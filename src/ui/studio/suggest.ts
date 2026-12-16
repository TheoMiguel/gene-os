import { gcContent } from '../../engine/composition';
import { tmNearestNeighbor } from '../../engine/primers';
import type { RestrictionScan } from '../../engine/restriction';
import type { SeqRecord, Span } from '../../engine/types';
import type { AnalysisTab } from '../../state/documents';
import type { SelectionRange } from '../../state/view';
import type { MessageKey } from '../i18n/en';

/**
 * What a proposal does when the user takes it. Each one names the tool it opens and everything that tool
 * needs, so the suggestion engine stays pure and `apply.ts` is the only place that touches view state.
 */
export type SuggestionAction =
  /** Design primer pairs that amplify `span`. */
  | { readonly kind: 'designPcr'; readonly span: Span }
  /** Analyse the selected stretch as an oligo (Tm, hairpin, dimers, where it binds). */
  | { readonly kind: 'oligo'; readonly seq: string }
  /** Cut the molecule with these enzymes; they release `span` in one fragment. */
  | { readonly kind: 'digest'; readonly enzymes: readonly string[] }
  /** Read the region in protein. */
  | { readonly kind: 'translate'; readonly span: Span }
  /** Record the region as an annotation. */
  | { readonly kind: 'annotate'; readonly span: Span }
  /** Take the region into the cloning designer as the insert. */
  | { readonly kind: 'clone'; readonly span: Span }
  /** Look for the selected stretch elsewhere in the sequence. */
  | { readonly kind: 'findMotif'; readonly seq: string };

export interface Suggestion {
  readonly id: string;
  /** The tool the proposal opens, which the rail highlights. */
  readonly tool: AnalysisTab;
  readonly titleKey: MessageKey;
  readonly titleParams?: Readonly<Record<string, string | number>>;
  /** Why the proposal is being made, in numbers the user can check. */
  readonly detailKey: MessageKey;
  readonly detailParams?: Readonly<Record<string, string | number>>;
  readonly action: SuggestionAction;
}

export interface SuggestContext {
  readonly record: SeqRecord;
  readonly selection: SelectionRange | null;
  /** The restriction scan of the record, when it has finished. Digestion proposals need it. */
  readonly scan: RestrictionScan | null;
}

/** Shortest selection that is worth designing primers around; below it the flanks carry the whole product. */
export const MIN_PCR_BASES = 40;
/** Longest region the primer designer is offered for: beyond it a single PCR product is not realistic. */
export const MAX_PCR_BASES = 20_000;
/** Length range where a selection reads as an oligo rather than as a region. */
export const OLIGO_RANGE = { min: 15, max: 45 } as const;
/** How far from the selection an enzyme may cut and still count as flanking it. */
export const FLANK_BASES = 4_000;
/** The most proposals shown at once. */
export const MAX_SUGGESTIONS = 6;

const number = (value: number) => value.toLocaleString();

/** `1,234–2,345` in the 1-based inclusive positions the UI shows everywhere. */
export function rangeLabel(span: Span): string {
  return `${number(span.start + 1)}–${number(span.end)}`;
}

/** A length as bp or kb, for a sentence rather than a table. */
export function sizeLabel(bases: number): string {
  return bases >= 1_000 ? `${(bases / 1_000).toFixed(bases >= 10_000 ? 0 : 1)} kb` : `${number(bases)} bp`;
}

export interface ExcisionPair {
  readonly upstream: string;
  readonly downstream: string;
  /** Top-strand cut positions of the two enzymes. */
  readonly cuts: readonly [number, number];
  /** Bases in the fragment the two cuts release. */
  readonly fragment: number;
}

/**
 * Two unique cutters that release `span` in one fragment: one cuts once before it, the other once after it,
 * and neither cuts inside. Only unique cutters qualify, so the digest leaves exactly two fragments and the one
 * carrying the selection is unambiguous. On a circular molecule "before" may be on the other side of the
 * origin, which is where a plasmid's own sites often are. The closest pair wins, since it leaves the least
 * extra sequence. Returns null when no such pair lies within `FLANK_BASES`.
 */
export function excisionPair(scan: RestrictionScan, span: Span): ExcisionPair | null {
  const n = scan.length;
  const circular = scan.topology === 'circular';
  const inside = (cut: number) => cut > span.start && cut < span.end;
  const unique: Array<{ name: string; cut: number }> = [];
  for (const entry of scan.sites) {
    const cut = entry.topCuts[0];
    if (entry.topCuts.length !== 1 || cut === undefined || inside(cut)) continue;
    unique.push({ name: entry.enzyme.name, cut });
  }
  /** Bases from the cut to the start of the selection, going forward; null when it is on the wrong side. */
  const before = (cut: number) => {
    if (cut <= span.start) return span.start - cut;
    return circular ? n - cut + span.start : null;
  };
  const after = (cut: number) => {
    if (cut >= span.end) return cut - span.end;
    return circular ? n - span.end + cut : null;
  };
  const nearest = (distance: (cut: number) => number | null) =>
    unique
      .map((one) => ({ ...one, gap: distance(one.cut) }))
      .filter((one): one is { name: string; cut: number; gap: number } => one.gap !== null)
      .filter((one) => one.gap <= FLANK_BASES)
      .sort((a, b) => a.gap - b.gap)[0];

  const upstream = nearest(before);
  const downstream = nearest(after);
  if (!upstream || !downstream || upstream.name === downstream.name) return null;
  const fragment = span.end - span.start + upstream.gap + downstream.gap;
  if (circular && fragment >= n) return null;
  return {
    upstream: upstream.name,
    downstream: downstream.name,
    cuts: [upstream.cut, downstream.cut],
    fragment,
  };
}

/** Unique cutters that do not cut inside `span`: the enzymes a digest can use without touching the region. */
export function cleanUniqueCutters(scan: RestrictionScan, span: Span | null): string[] {
  const names: string[] = [];
  for (const entry of scan.sites) {
    const cut = entry.topCuts[0];
    if (entry.topCuts.length !== 1 || cut === undefined) continue;
    if (span && cut > span.start && cut < span.end) continue;
    names.push(entry.enzyme.name);
  }
  return names;
}

function selectionSuggestions(ctx: SuggestContext, span: Span): Suggestion[] {
  const { record } = ctx;
  const bases = span.end - span.start;
  const nucleotide = record.alphabet !== 'protein';
  const text = record.seq.slice(span.start, span.end);
  const where = rangeLabel(span);
  const out: Suggestion[] = [];

  if (nucleotide && bases >= MIN_PCR_BASES && bases <= MAX_PCR_BASES) {
    out.push({
      id: 'designPcr',
      tool: 'primers',
      titleKey: 'studio.suggest.pcr',
      titleParams: { size: sizeLabel(bases) },
      detailKey: 'studio.suggest.pcrWhy',
      detailParams: { range: where, gc: (gcContent(text) * 100).toFixed(0) },
      action: { kind: 'designPcr', span },
    });
  }

  if (nucleotide && bases >= OLIGO_RANGE.min && bases <= OLIGO_RANGE.max) {
    out.push({
      id: 'oligo',
      tool: 'primers',
      titleKey: 'studio.suggest.oligo',
      detailKey: 'studio.suggest.oligoWhy',
      detailParams: {
        length: number(bases),
        tm: tmNearestNeighbor(text.replaceAll('U', 'T')).toFixed(1),
      },
      action: { kind: 'oligo', seq: text },
    });
  }

  if (nucleotide && ctx.scan) {
    const pair = excisionPair(ctx.scan, span);
    if (pair) {
      out.push({
        id: 'excise',
        tool: 'digest',
        titleKey: 'studio.suggest.excise',
        titleParams: { a: pair.upstream, b: pair.downstream },
        detailKey: 'studio.suggest.exciseWhy',
        detailParams: {
          a: number(pair.cuts[0] + 1),
          b: number(pair.cuts[1] + 1),
          size: sizeLabel(pair.fragment),
        },
        action: { kind: 'digest', enzymes: [pair.upstream, pair.downstream] },
      });
    } else {
      const clean = cleanUniqueCutters(ctx.scan, span);
      if (clean.length > 0) {
        out.push({
          id: 'digestClean',
          tool: 'digest',
          titleKey: 'studio.suggest.digestClean',
          detailKey: 'studio.suggest.digestCleanWhy',
          detailParams: { count: clean.length, names: clean.slice(0, 3).join(', ') },
          action: { kind: 'digest', enzymes: clean.slice(0, 3) },
        });
      }
    }
  }

  if (nucleotide && bases >= 60) {
    out.push({
      id: 'translate',
      tool: 'proteins',
      titleKey: 'studio.suggest.translate',
      detailKey: 'studio.suggest.translateWhy',
      detailParams: { residues: number(Math.floor(bases / 3)), range: where },
      action: { kind: 'translate', span },
    });
  }

  if (nucleotide && bases >= 100) {
    out.push({
      id: 'clone',
      tool: 'cloning',
      titleKey: 'studio.suggest.clone',
      detailKey: 'studio.suggest.cloneWhy',
      detailParams: { size: sizeLabel(bases) },
      action: { kind: 'clone', span },
    });
  }

  if (nucleotide && bases <= 30) {
    out.push({
      id: 'findMotif',
      tool: 'search',
      titleKey: 'studio.suggest.find',
      detailKey: 'studio.suggest.findWhy',
      detailParams: { length: number(bases) },
      action: { kind: 'findMotif', seq: text },
    });
  }

  out.push({
    id: 'annotate',
    tool: 'features',
    titleKey: 'studio.suggest.annotate',
    detailKey: 'studio.suggest.annotateWhy',
    detailParams: { range: where },
    action: { kind: 'annotate', span },
  });

  return out;
}

function recordSuggestions(ctx: SuggestContext): Suggestion[] {
  const { record, scan } = ctx;
  if (record.alphabet === 'protein') return [];
  const out: Suggestion[] = [];
  if (scan) {
    const unique = cleanUniqueCutters(scan, null);
    if (unique.length > 0) {
      out.push({
        id: 'digestUnique',
        tool: 'digest',
        titleKey: 'studio.suggest.digestUnique',
        detailKey: 'studio.suggest.digestUniqueWhy',
        detailParams: { count: unique.length, names: unique.slice(0, 3).join(', ') },
        action: { kind: 'digest', enzymes: unique.slice(0, 2) },
      });
    }
  }
  if (record.seq.length >= 300) {
    out.push({
      id: 'orfs',
      tool: 'proteins',
      titleKey: 'studio.suggest.orfs',
      detailKey: 'studio.suggest.orfsWhy',
      detailParams: { size: sizeLabel(record.seq.length) },
      action: { kind: 'translate', span: { start: 0, end: record.seq.length } },
    });
  }
  return out;
}

/**
 * What the workspace proposes right now: with a selection, the things worth doing to that stretch of sequence;
 * without one, a few openings for the whole record. Pure, so the list is a test and not a judgement call.
 */
export function suggestions(ctx: SuggestContext): readonly Suggestion[] {
  const span = ctx.selection ? { start: ctx.selection.start, end: ctx.selection.end } : null;
  const list = span && span.end > span.start ? selectionSuggestions(ctx, span) : recordSuggestions(ctx);
  return list.slice(0, MAX_SUGGESTIONS);
}

/** The proposals one tool can act on, for that tool's own page. Filtered before the cap, so none is lost. */
export function suggestionsFor(ctx: SuggestContext, tool: AnalysisTab): readonly Suggestion[] {
  const span = ctx.selection ? { start: ctx.selection.start, end: ctx.selection.end } : null;
  const list = span && span.end > span.start ? selectionSuggestions(ctx, span) : recordSuggestions(ctx);
  return list.filter((one) => one.tool === tool).slice(0, MAX_SUGGESTIONS);
}
