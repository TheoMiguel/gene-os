import { useMemo, useState } from 'preact/hooks';
import { proteinProperties } from '../../../engine/summary';
import { useAnalysis } from '../../../state/analysis';
import type { SeqDocument } from '../../../state/documents';
import { settings, useAdvanced } from '../../../state/settings';
import { t } from '../../i18n';
import { ViewTiles } from '../../studio/tiles/ViewTiles';
import { useContainerWidth } from '../../viz/useContainerSize';
import { BaseStrip } from './BaseStrip';
import { NucleotideCharts } from './ChartsSection';
import { FeaturesSection } from './FeaturesSection';
import { buildKpis, KpiGrid, type PiSource } from './Kpis';
import { compositionRows, formatInt, isWideHero, longestOrfs, minOrfCodons, readTopology } from './model';
import { OrganismCard } from './OrganismCard';
import { ProteinSection, type ProteinSource } from './ProteinSection';
import { BareSections } from './Section';

const PICKABLE_ORFS = 10;

/** The Summary of a DNA or RNA record. */
export function NucleotideSummary({ doc }: { readonly doc: SeqDocument }) {
  const language = settings.value.language;
  const advanced = useAdvanced();
  const { record } = doc;
  const length = record.seq.length;

  const stats = useAnalysis(doc, 'summary', {});
  const organism = useAnalysis(doc, 'organism', {});
  const minCodons = minOrfCodons(length);
  const orfs = useAnalysis(doc, 'orfs', { minCodons });
  const [picked, setPicked] = useState(0);

  const reading = readTopology(record, organism.status === 'ready' ? organism.value : organism.status);

  const orfList = orfs.status === 'ready' ? orfs.value : null;
  const choices = useMemo(() => (orfList ? longestOrfs(orfList, PICKABLE_ORFS) : []), [orfList]);
  const index = Math.min(picked, Math.max(0, choices.length - 1));
  const orf = choices[index];
  const properties = useMemo(() => (orf ? proteinProperties(orf.protein) : null), [orf]);

  const pi: PiSource =
    orfs.status === 'pending'
      ? { kind: 'pending' }
      : orfs.status === 'failed'
        ? { kind: 'failed' }
        : !orf || !properties || !Number.isFinite(properties.isoelectricPoint)
          ? { kind: 'none' }
          : {
              kind: 'ready',
              value: properties.isoelectricPoint,
              note: t('summary.kpi.piOrf', { length: formatInt(orf.lengthAa, language) }),
            };

  const source: ProteinSource =
    orfs.status === 'failed'
      ? { kind: 'failed', reason: orfs.reason }
      : orfs.status === 'pending'
        ? { kind: 'pending' }
        : properties
          ? { kind: 'ready', properties, picker: { orfs: choices, index, onPick: setPicked } }
          : { kind: 'none' };

  const cards = buildKpis({
    record,
    language,
    stats,
    reading,
    pi,
    vectorParts: organism.status === 'ready' ? organism.value.metrics.vectorParts : null,
  });
  const rows = stats.status === 'ready' ? compositionRows(stats.value.counts, record.alphabet, length) : null;

  // Wide, the figures and the base composition sit side by side and stretch to the organism card's height.
  const side = useContainerWidth();
  const wide = isWideHero(side.width);

  return (
    <div class="summary" data-testid="summary">
      <div class={`summary-hero${wide ? ' wide' : ''}`}>
        <OrganismCard state={organism} language={language} advanced={advanced} />
        <div class="summary-hero-side" ref={side.ref}>
          {stats.status === 'failed' && (
            <p class="summary-error">{t('summary.stats.failed', { reason: stats.reason })}</p>
          )}
          <KpiGrid cards={cards} maxColumns={wide ? 1 : 2} />
          <div class="bracket-box strip-card" aria-busy={rows === null}>
            <div class="bracket-inner" />
            <div class="field-label">{t('summary.strip.title')}</div>
            {rows ? (
              <BaseStrip rows={rows} language={language} list={wide} />
            ) : (
              <div class="strip-placeholder" aria-hidden="true" />
            )}
          </div>
        </div>
      </div>
      <BareSections.Provider value={true}>
        <ViewTiles
          docId={doc.id}
          tool="summary"
          tiles={[
            {
              id: 'charts',
              title: t('summary.section.charts'),
              // A curve over the whole sequence needs more width than a list does before its axis labels
              // start running together, so this window breaks onto a row of its own sooner.
              minWidth: 380,
              children: <NucleotideCharts doc={doc} advanced={advanced} />,
            },
            {
              id: 'features',
              title: t('summary.section.features'),
              children: <FeaturesSection doc={doc} language={language} />,
            },
            {
              id: 'translation',
              title: t('summary.section.translation'),
              children: (
                <ProteinSection
                  source={source}
                  title={t('summary.section.translation')}
                  language={language}
                  minCodons={minCodons}
                />
              ),
            },
          ]}
        />
      </BareSections.Provider>
    </div>
  );
}
