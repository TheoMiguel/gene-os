import { useAnalysis } from '../../../state/analysis';
import type { SeqDocument } from '../../../state/documents';
import { settings, useAdvanced } from '../../../state/settings';
import { t } from '../../i18n';
import { ViewTiles } from '../../studio/tiles/ViewTiles';
import { useContainerWidth } from '../../viz/useContainerSize';
import { ProteinCharts } from './ChartsSection';
import { CompositionSection } from './CompositionSection';
import { buildKpis, KpiGrid, type PiSource } from './Kpis';
import { formatFixed, isWideHero } from './model';
import { OrganismCard } from './OrganismCard';
import { ProteinSection, type ProteinSource } from './ProteinSection';
import { BareSections } from './Section';

/** The Summary of a protein record: its own properties and a hydropathy curve in place of the nucleotide scans. */
export function ProteinSummary({ doc }: { readonly doc: SeqDocument }) {
  const language = settings.value.language;
  const advanced = useAdvanced();
  const { record } = doc;
  const stats = useAnalysis(doc, 'summary', {});
  const organism = useAnalysis(doc, 'organism', {});
  const properties = stats.status === 'ready' ? stats.value.protein : undefined;

  const pi: PiSource =
    stats.status === 'pending'
      ? { kind: 'pending' }
      : !properties || !Number.isFinite(properties.isoelectricPoint)
        ? { kind: 'failed' }
        : {
            kind: 'ready',
            value: properties.isoelectricPoint,
            note: t('summary.kpi.piProtein', { charge: formatFixed(properties.charge, 2, language) }),
          };
  const source: ProteinSource =
    stats.status === 'failed'
      ? { kind: 'failed', reason: stats.reason }
      : properties
        ? { kind: 'ready', properties }
        : { kind: 'pending' };

  const cards = buildKpis({
    record,
    language,
    stats,
    reading: { topology: record.topology, basis: 'stated' },
    pi,
  });

  // Wide, the figures run in one column that stretches to the organism card's height.
  const side = useContainerWidth();
  const wide = isWideHero(side.width);

  return (
    <div class="summary" data-testid="summary">
      <div class={`summary-hero${wide ? ' wide' : ''}`}>
        <OrganismCard state={organism} language={language} advanced={advanced} />
        <div class="summary-hero-side figures-only" ref={side.ref}>
          {stats.status === 'failed' && (
            <p class="summary-error">{t('summary.stats.failed', { reason: stats.reason })}</p>
          )}
          {/* A protein's hero has no base strip beside the figures, so wide they go two across rather than
              running one per line over the whole width. */}
          <KpiGrid cards={cards} maxColumns={2} />
        </div>
      </div>
      <BareSections.Provider value={true}>
        <ViewTiles
          docId={doc.id}
          tool="summary"
          // No map takes the left of the page here, so the protein's own figures and its composition open side
          // by side and the hydropathy curve, which wants the width, takes the row under them.
          direction={[['protein', 'hydropathy'], ['composition']]}
          tiles={[
            {
              id: 'composition',
              title: t('summary.section.composition'),
              children: (
                <CompositionSection
                  stats={stats}
                  alphabet="protein"
                  length={record.seq.length}
                  language={language}
                />
              ),
            },
            {
              id: 'hydropathy',
              title: t('summary.section.hydropathy'),
              minWidth: 380,
              children: <ProteinCharts doc={doc} advanced={advanced} />,
            },
            {
              id: 'protein',
              title: t('summary.section.protein'),
              children: (
                <ProteinSection
                  source={source}
                  title={t('summary.section.protein')}
                  language={language}
                  minCodons={0}
                />
              ),
            },
          ]}
        />
      </BareSections.Provider>
    </div>
  );
}
