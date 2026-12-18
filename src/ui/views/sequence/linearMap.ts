import { featureItem, type MapItem, siteItem } from './mapItems';
import type { MapFeature, MapFeatures, MapSite } from './mapModel';
import { fitText, LABEL_FONT, LABEL_HEIGHT, niceStep, textWidth } from './mapText';
import { assignLanes, packRows } from './packing';

const MARGIN_X = 18;
const TOP = 10;
const LANE_PITCH = 16;
const BAR_HEIGHT = 12;
const PRIMER_PITCH = 10;
const MAX_ENZYME_ROWS = 7;
const MAX_FEATURE_ROWS = 6;
const MAX_LABELS = 300;
const MIN_BAR_PX = 1.5;
const HEAD_PX = 8;
const LABEL_GAP = 8;
/**
 * Room kept clear along the bottom of the map for the buttons that sit in its corners, so a label is never
 * laid under one of them.
 */
const CORNER_RESERVE = 46;
/** Rows of feature labels that may be placed in the band above the lanes. */
const MAX_TOP_ROWS = 4;

export interface LinearWindow {
  readonly start: number;
  readonly end: number;
}

export interface LinearBar {
  readonly id: string;
  readonly kind: 'feature' | 'primer';
  readonly d: string;
  readonly color: string;
}

export interface LinearLabel {
  readonly key: string;
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly anchor: 'start' | 'middle';
  /** `x1 y1 x2 y2` of the leader line, absent for a label inside its bar. */
  readonly leader?: readonly [number, number, number, number];
  readonly kind: 'feature' | 'primer' | 'site';
  readonly inside: boolean;
}

export interface LinearScene {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly baseline: number;
  readonly x: (position: number) => number;
  readonly scale: readonly { readonly x: number; readonly label: string }[];
  readonly bars: readonly LinearBar[];
  readonly ticks: readonly {
    readonly id: string;
    readonly enzyme: string;
    readonly x: number;
    readonly y1: number;
    readonly y2: number;
  }[];
  readonly labels: readonly LinearLabel[];
  readonly items: ReadonlyMap<string, MapItem>;
  readonly hiddenSites: number;
}

export interface LinearInput {
  readonly length: number;
  readonly window: LinearWindow;
  readonly features: MapFeatures;
  readonly primers: MapFeatures;
  readonly sites: readonly MapSite[];
  /** Cuts left out of `sites` because of the tick limit. */
  readonly hiddenSites: number;
  readonly recognition: ReadonlyMap<string, string>;
  readonly picked: ReadonlySet<string>;
  readonly width: number;
  readonly height: number;
}

interface Piece {
  readonly start: number;
  readonly end: number;
}

/** Pieces of a feature on a linear display: a piece across the origin shows at both ends of the molecule. */
function displayPieces(feature: MapFeature, length: number): Piece[] {
  return feature.pieces.flatMap((piece) =>
    piece.end <= length
      ? [piece]
      : [
          { start: piece.start, end: length },
          { start: 0, end: piece.end - length },
        ],
  );
}

const fmt = (n: number) => n.toFixed(1);

/** Lanes for the features in view alone, so zooming into a few features packs them into the lanes next to the scale. */
function laneFeatures(list: readonly MapFeature[], length: number, gapBases: number) {
  const { lanes, count } = assignLanes(
    list.map((feature) => ({ start: feature.start, end: feature.end })),
    length,
    gapBases,
  );
  return { laneOf: new Map(list.map((feature, i) => [feature.id, lanes[i] ?? 0])), count };
}

/** Rectangle with an arrowhead on one end (`strand` 0: plain). */
export function barPath(x0: number, x1: number, y: number, height: number, strand: 1 | -1 | 0): string {
  const head = Math.min(HEAD_PX, x1 - x0);
  const mid = y + height / 2;
  const bottom = y + height;
  if (strand === 1)
    return `M${fmt(x0)} ${fmt(y)}H${fmt(x1 - head)}L${fmt(x1)} ${fmt(mid)}L${fmt(x1 - head)} ${fmt(bottom)}H${fmt(x0)}Z`;
  if (strand === -1)
    return `M${fmt(x1)} ${fmt(y)}H${fmt(x0 + head)}L${fmt(x0)} ${fmt(mid)}L${fmt(x0 + head)} ${fmt(bottom)}H${fmt(x1)}Z`;
  return `M${fmt(x0)} ${fmt(y)}H${fmt(x1)}V${fmt(bottom)}H${fmt(x0)}Z`;
}

/**
 * Everything the linear map draws for the visible `window` of bases: only elements inside it are laid out, so
 * zooming into a dense region spreads its labels out. Enzyme labels stack in rows above the scale, feature labels in
 * rows below the lanes, or sit inside a bar that is wide enough.
 */
export function buildLinearScene(input: LinearInput): LinearScene {
  const { length, width, height, window } = input;
  const left = MARGIN_X;
  const right = Math.max(left + 40, width - MARGIN_X);
  const span = Math.max(1, window.end - window.start);
  const x = (position: number) => left + ((position - window.start) / span) * (right - left);
  const visible = (start: number, end: number) =>
    end >= window.start - span * 0.02 && start <= window.end + span * 0.02;
  const items = new Map<string, MapItem>();

  const sites = input.sites.filter((site) => visible(site.boundary, site.boundary));
  const labelled = sites
    .map((site) => ({
      site,
      priority: input.picked.has(site.enzyme) ? 90 : site.count === 1 ? 60 : 20 - Math.min(10, site.count),
    }))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, MAX_LABELS);
  const siteTexts = labelled.map(({ site }) => `${site.enzyme} (${site.cut.toLocaleString()})`);
  const clampCenter = (center: number, half: number) => Math.min(Math.max(center, left + half), right - half);
  const siteCenters = labelled.map(({ site }, i) =>
    clampCenter(x(site.boundary), textWidth(siteTexts[i] as string) / 2),
  );
  const siteRows = packRows(
    labelled.map(({ priority }, i) => {
      const half = textWidth(siteTexts[i] as string) / 2;
      return { start: (siteCenters[i] as number) - half, end: (siteCenters[i] as number) + half, priority };
    }),
    LABEL_GAP,
    MAX_ENZYME_ROWS,
  );
  const enzymeRows = Math.max(0, ...siteRows.map((row) => row + 1));
  const baseline = TOP + (enzymeRows > 0 ? enzymeRows * LABEL_HEIGHT + 6 : 0) + 10;

  const inView = (feature: MapFeature) =>
    displayPieces(feature, length).some((piece) => visible(piece.start, piece.end));
  const gapBases = (span * 10) / (right - left);
  const shownFeatures = input.features.features.filter(inView);
  const shownPrimers = input.primers.features.filter(inView);
  const featureLanes = laneFeatures(shownFeatures, length, gapBases);
  const primerLayout = laneFeatures(shownPrimers, length, gapBases);
  const primerLanes = primerLayout.count;
  const primerTop = baseline + 24;
  const lanesTop = primerTop + (primerLanes > 0 ? primerLanes * PRIMER_PITCH + 8 : 0);
  // How the lanes are spaced for a given top: the lower they start, the less room is left under them.
  const pitchFrom = (top: number) => {
    const bottom = Math.max(top + 40, height - CORNER_RESERVE);
    const free = Math.max(0, bottom - top - 8 - MAX_FEATURE_ROWS * LABEL_HEIGHT * 0.5);
    return featureLanes.count > 0 ? Math.min(LANE_PITCH, Math.max(7, free / featureLanes.count)) : LANE_PITCH;
  };
  // Decisions about labels are taken against the tightest the lanes could be, so that reserving the band
  // above them, which pushes them down, can never turn a label that was laid beside its bar into one that no
  // longer fits there.
  const draftPitch = pitchFrom(lanesTop + MAX_TOP_ROWS * LABEL_HEIGHT);

  const scale: { x: number; label: string }[] = [];
  const step = niceStep(span, Math.max(3, (right - left) / 110));
  for (let position = Math.ceil(window.start / step) * step; position <= window.end; position += step) {
    scale.push({ x: x(position), label: position.toLocaleString() });
  }

  const bars: LinearBar[] = [];
  const laneIn = (feature: MapFeature, kind: 'feature' | 'primer') =>
    (kind === 'feature' ? featureLanes : primerLayout).laneOf.get(feature.id) ?? 0;

  /** The widest piece of each element on screen: what its label is laid out against. */
  const widest = new Map<
    string,
    { feature: MapFeature; kind: 'feature' | 'primer'; x0: number; x1: number }
  >();
  const pieceBox = (piece: Piece) => {
    const x0 = x(Math.max(piece.start, window.start));
    return { x0, x1: Math.max(x(Math.min(piece.end, window.end)), x0 + MIN_BAR_PX) };
  };
  for (const [list, kind] of [
    [shownFeatures, 'feature'],
    [shownPrimers, 'primer'],
  ] as const) {
    for (const feature of list) {
      for (const piece of displayPieces(feature, length)) {
        if (!visible(piece.start, piece.end)) continue;
        const box = pieceBox(piece);
        const id = `${kind === 'feature' ? 'f' : 'p'}:${feature.id}`;
        const known = widest.get(id);
        if (!known || box.x1 - box.x0 > known.x1 - known.x0) widest.set(id, { feature, kind, ...box });
      }
    }
  }

  // Where a bar's lane is clear to its right, its label goes there rather than in a band with a leader line.
  const laneBars = new Map<string, { x0: number; x1: number }[]>();
  for (const entry of widest.values()) {
    const key = `${entry.kind}:${laneIn(entry.feature, entry.kind)}`;
    const list = laneBars.get(key) ?? [];
    list.push({ x0: entry.x0, x1: entry.x1 });
    laneBars.set(key, list);
  }
  for (const list of laneBars.values()) list.sort((a, b) => a.x0 - b.x0);
  const roomRightOf = (entry: { feature: MapFeature; kind: 'feature' | 'primer'; x1: number }) => {
    const list = laneBars.get(`${entry.kind}:${laneIn(entry.feature, entry.kind)}`) ?? [];
    const next = list.find((bar) => bar.x0 > entry.x1 + 1);
    return (next ? next.x0 : right) - entry.x1;
  };

  /**
   * What each label does: sit in its bar, stand beside it, or go in a band with a line to it. A band below
   * the lanes alone meant a line the height of the picture for anything in the top lanes, so elements in the
   * upper half of a tall block of lanes are labelled in a band above them instead, with a short line up.
   */
  const splitBands = featureLanes.count * draftPitch > 140;
  const placement = new Map<string, 'inside' | 'beside' | 'up' | 'down'>();
  for (const [id, entry] of widest) {
    const text = entry.feature.name;
    if (entry.kind === 'feature' && entry.x1 - entry.x0 >= textWidth(text) + HEAD_PX + 8) {
      placement.set(id, 'inside');
    } else if (
      entry.kind === 'feature' &&
      draftPitch >= LABEL_HEIGHT &&
      roomRightOf(entry) >= textWidth(text) + 10
    ) {
      placement.set(id, 'beside');
    } else {
      const upper = entry.kind === 'feature' && laneIn(entry.feature, entry.kind) < featureLanes.count / 2;
      placement.set(id, splitBands && upper ? 'up' : 'down');
    }
  }

  /** Lays a set of labels out in rows, packed so that none of them covers another. */
  const band = (ids: readonly string[], maxRows: number) => {
    const entries = ids.map((id) => widest.get(id) as NonNullable<ReturnType<typeof widest.get>>);
    const texts = entries.map((entry) => fitText(entry.feature.name, 140));
    const centers = entries.map((entry, i) =>
      clampCenter((entry.x0 + entry.x1) / 2, textWidth(texts[i] as string) / 2),
    );
    const rows = packRows(
      entries.map((entry, i) => {
        const half = textWidth(texts[i] as string) / 2;
        return {
          start: (centers[i] as number) - half,
          end: (centers[i] as number) + half,
          priority: entry.kind === 'feature' ? 70 : 40,
        };
      }),
      LABEL_GAP,
      maxRows,
    );
    return { ids, entries, texts, centers, rows, count: Math.max(0, ...rows.map((row) => row + 1)) };
  };
  const inBand = (what: 'up' | 'down') =>
    [...placement].filter(([, where]) => where === what).map(([id]) => id);
  const above = band(inBand('up'), MAX_TOP_ROWS);

  const featureTop = lanesTop + above.count * LABEL_HEIGHT;
  const floor = Math.max(featureTop + 40, height - CORNER_RESERVE);
  const pitch = pitchFrom(featureTop);
  const barHeight = Math.min(BAR_HEIGHT, pitch - 3);
  const lanesBottom = featureTop + featureLanes.count * pitch;
  const addBars = (list: readonly MapFeature[], kind: 'feature' | 'primer') => {
    for (const feature of list) {
      const item = featureItem(feature, length, kind);
      const pieces = displayPieces(feature, length).filter((piece) => visible(piece.start, piece.end));
      if (pieces.length === 0) continue;
      items.set(item.id, item);
      const y =
        kind === 'feature'
          ? featureTop + laneIn(feature, kind) * pitch + (pitch - barHeight) / 2
          : primerTop + laneIn(feature, kind) * PRIMER_PITCH;
      const h = kind === 'feature' ? barHeight : PRIMER_PITCH - 4;
      pieces.forEach((piece, index) => {
        const x0 = x(Math.max(piece.start, window.start));
        const x1 = Math.max(x(Math.min(piece.end, window.end)), x0 + MIN_BAR_PX);
        const last = pieces.length - 1;
        const head = feature.strand === 1 ? index === last : index === 0;
        const clippedStart = piece.start < window.start;
        const clippedEnd = piece.end > window.end;
        const strand = head && !(feature.strand === 1 ? clippedEnd : clippedStart) ? feature.strand : 0;
        bars.push({ id: item.id, kind, d: barPath(x0, x1, y, h, strand), color: feature.color });
      });
    }
  };
  addBars(shownFeatures, 'feature');
  addBars(shownPrimers, 'primer');

  const labels: LinearLabel[] = [];
  const barTop = (entry: { feature: MapFeature; kind: 'feature' | 'primer' }) =>
    entry.kind === 'feature'
      ? featureTop + laneIn(entry.feature, entry.kind) * pitch + (pitch - barHeight) / 2
      : primerTop + laneIn(entry.feature, entry.kind) * PRIMER_PITCH;
  const barBottom = (entry: { feature: MapFeature; kind: 'feature' | 'primer' }) =>
    barTop(entry) + (entry.kind === 'feature' ? barHeight : PRIMER_PITCH - 4);

  for (const [id, entry] of widest) {
    const where = placement.get(id);
    if (where !== 'inside' && where !== 'beside') continue;
    labels.push({
      key: id,
      id,
      text: entry.feature.name,
      x: where === 'inside' ? entry.x0 + 5 : entry.x1 + 4,
      y: barTop(entry) + barHeight / 2 + LABEL_FONT * 0.35,
      anchor: 'start',
      kind: entry.kind,
      inside: where === 'inside',
    });
  }

  // The band above the lanes was packed before the lanes were placed, so that the room it takes is known;
  // the one below is packed now, with whatever room is left under them.
  // Anything the band above had no room for falls to the band below rather than going unlabelled.
  const spilled = above.ids.filter((_, i) => (above.rows[i] as number) < 0);
  const below = band([...inBand('down'), ...spilled], MAX_FEATURE_ROWS);
  const labelsTop = Math.min(
    Math.max(lanesBottom, primerLanes > 0 ? primerTop + primerLanes * PRIMER_PITCH : 0) + 6,
    Math.max(featureTop, floor - below.count * LABEL_HEIGHT),
  );
  const placeBand = (
    laid: ReturnType<typeof band>,
    yOf: (row: number) => number,
    anchorOf: (entry: { feature: MapFeature; kind: 'feature' | 'primer' }) => number,
    meets: (y: number) => number,
  ) => {
    laid.entries.forEach((entry, i) => {
      const row = laid.rows[i] as number;
      if (row < 0) return;
      const y = yOf(row);
      const cx = laid.centers[i] as number;
      labels.push({
        key: laid.ids[i] as string,
        id: laid.ids[i] as string,
        text: laid.texts[i] as string,
        x: cx,
        y,
        anchor: 'middle',
        leader: [(entry.x0 + entry.x1) / 2, anchorOf(entry), cx, meets(y)],
        kind: entry.kind,
        inside: false,
      });
    });
  };
  // Above the lanes the rows read upwards from the lanes, so the nearest row is the one closest to them.
  placeBand(
    above,
    (row) => lanesTop + (above.count - 1 - row) * LABEL_HEIGHT + LABEL_FONT,
    barTop,
    (y) => y + 3,
  );
  placeBand(
    below,
    (row) => labelsTop + row * LABEL_HEIGHT + LABEL_FONT,
    barBottom,
    (y) => y - LABEL_FONT,
  );

  const ticks = sites.slice(0, 4000).map((site) => {
    const item = siteItem(site, input.recognition.get(site.enzyme) ?? '', length);
    items.set(item.id, item);
    return { id: item.id, enzyme: site.enzyme, x: x(site.boundary), y1: baseline - 9, y2: baseline };
  });
  labelled.forEach(({ site }, i) => {
    const row = siteRows[i] as number;
    if (row < 0) return;
    const text = siteTexts[i] as string;
    const tick = x(site.boundary);
    const cx = siteCenters[i] as number;
    const y = baseline - 14 - row * LABEL_HEIGHT;
    labels.push({
      key: `s:${site.id}`,
      id: `s:${site.id}`,
      text,
      x: cx,
      y,
      anchor: 'middle',
      leader: [tick, baseline - 9, cx, y + 3],
      kind: 'site',
      inside: false,
    });
  });

  return {
    width,
    height,
    left,
    right,
    baseline,
    x,
    scale,
    bars,
    ticks,
    labels,
    items,
    hiddenSites: input.hiddenSites + sites.length - ticks.length,
  };
}
