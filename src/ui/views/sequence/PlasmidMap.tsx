import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { SeqRecord } from '../../../engine/types';
import type { ViewState } from '../../../state/view';
import { t } from '../../i18n';
import { useElementSize } from '../../viz/useContainerSize';
import { CircularOverlay, CircularStatic } from './CircularContent';
import { buildCircularScene } from './circularMap';
import { LayerChips } from './LayerChips';
import { LinearOverlay, LinearStatic } from './LinearContent';
import { buildLinearScene } from './linearMap';
import type { MapItem } from './mapItems';
import { type ChosenSites, layoutFeatures, type SiteDisplay } from './mapModel';
import {
  type BaseWindow,
  type Camera,
  centerWindow,
  fitCamera,
  panCamera,
  panWindow,
  viewBoxOf,
  zoomCamera,
  zoomWindow,
} from './mapZoom';
import { PaneFrame } from './PaneFrame';
import { activePick, pickItem } from './pick';
import type { SequencePrefs } from './state';

const DRAG_THRESHOLD = 4;
const ZOOM_STEP = 1.6;
const SITE_DISPLAYS: readonly SiteDisplay[] = ['none', 'unique', 'few', 'all'];
/* The two shapes, as glyphs: two parallel strands for a linear molecule, a ring for a circular one. */
const SHAPE_ICONS = {
  linear: 'M3 9h18M3 15h18',
  circular: 'M12 3a9 9 0 1 0 0.001 0z',
} as const;
const DISPLAY_KEYS = {
  none: 'sv.map.sitesNone',
  unique: 'sv.map.sitesUnique',
  few: 'sv.map.sitesFew',
  all: 'sv.map.sitesAll',
} as const;

const NO_SITES: ChosenSites = { sites: [], hidden: 0 };

interface MapProps {
  readonly record: SeqRecord;
  /** The selection and caret the map draws and a click sets. A document's own state keeps every pane in step. */
  readonly view: ViewState;
  readonly prefs: SequencePrefs;
  /** The cuts to draw, chosen by the view from the scan, the display setting and the picked enzymes. Null draws none and hides the sites control. */
  readonly sites: ChosenSites | null;
  /** Recognition sequence of each enzyme, for the tooltip. */
  readonly recognition: ReadonlyMap<string, string>;
}

interface Drag {
  readonly x: number;
  readonly y: number;
  readonly camera: Camera;
  readonly window: BaseWindow;
  moved: boolean;
}

/**
 * The plasmid map: circular for a circular molecule and linear for a linear one unless the user chooses, with
 * features in lanes, restriction ticks, primer arrows, a base-pair scale, collision-free labels, hover tooltips,
 * zoom and pan, and SVG and PNG export. A click selects the element in every pane.
 */
export function PlasmidMap({ record, view, prefs, sites, recognition }: MapProps) {
  const chosen = sites ?? NO_SITES;
  const length = record.seq.length;
  const shape = prefs.mapKind.value;
  const circular = shape === 'auto' ? record.topology === 'circular' : shape === 'circular';
  const display = prefs.siteDisplay.value;
  const picked = prefs.picked.value;
  const layers = view.overlays.value;
  const selection = view.selection.value;
  const caret = view.caret.value;
  const textWindow = view.window.value;
  const clicked = activePick(prefs.pick.value, selection);

  const stage = useElementSize();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [camera, setCamera] = useState<Camera>(() => fitCamera(stage.width, stage.height));
  const [zoomed, setZoomed] = useState<BaseWindow | null>(null);
  const mapWindow = zoomed ?? { start: 0, end: Math.max(1, length) };

  // The chips above the map say what it paints, as they do for the sequence text: a layer switched off is
  // laid out as if the record held none of it, so nothing of it is drawn or labelled.
  const features = useMemo(() => {
    const layout = (primer: boolean) =>
      layoutFeatures(
        layers[primer ? 'primer' : 'feature']
          ? record.features.filter((feature) => (feature.type === 'primer_bind') === primer)
          : [],
        length,
        record.topology === 'circular',
      );
    return { plain: layout(false), primers: layout(true) };
  }, [record.features, record.topology, length, layers.feature, layers.primer]);
  const shownSites = layers.restriction ? chosen : NO_SITES;

  const common = {
    length,
    features: features.plain,
    primers: features.primers,
    sites: shownSites.sites,
    hiddenSites: shownSites.hidden,
    recognition,
    picked,
    width: stage.width,
    height: stage.height,
  };
  const circularScene = useMemo(
    () => (circular && length > 0 ? buildCircularScene(common) : null),
    [circular, length, features, shownSites, recognition, picked, stage.width, stage.height],
  );
  const linearScene = useMemo(
    () => (!circular && length > 0 ? buildLinearScene({ ...common, window: mapWindow }) : null),
    [
      circular,
      length,
      features,
      shownSites,
      recognition,
      picked,
      stage.width,
      stage.height,
      mapWindow.start,
      mapWindow.end,
    ],
  );
  const scene = circularScene ?? linearScene;

  const lengthLabel = t('sv.map.bp', { length: length.toLocaleString() });
  const circularStatic = useMemo(
    () =>
      circularScene && (
        <CircularStatic
          scene={circularScene}
          name={record.name}
          length={length}
          picked={picked}
          lengthLabel={lengthLabel}
        />
      ),
    [circularScene, record.name, length, picked, lengthLabel],
  );
  const linearStatic = useMemo(
    () => linearScene && <LinearStatic scene={linearScene} picked={picked} />,
    [linearScene, picked],
  );

  const ordered = useMemo(
    () => (scene ? [...scene.items.values()].sort((a, b) => a.select.start - b.select.start) : []),
    [scene],
  );
  const highlight = [hover?.id, focused, clicked].filter((id): id is string => Boolean(id));

  useEffect(() => {
    if (circular || !zoomed || !selection || !clicked) return;
    if (selection.start < zoomed.start || selection.end > zoomed.end)
      setZoomed(centerWindow((selection.start + selection.end) / 2, zoomed.end - zoomed.start, length));
    // Only a new click moves the window; dragging the window must not be undone.
  }, [clicked]);

  const zoomBy = (factor: number, fx = 0.5, fy = 0.5) => {
    if (circular) setCamera((old) => zoomCamera(old, stage.width, stage.height, fx, fy, factor));
    else setZoomed((old) => zoomWindow(old ?? mapWindow, length, fx, factor));
  };
  const resetZoom = () => {
    setCamera(fitCamera(stage.width, stage.height));
    setZoomed(null);
  };
  const isZoomed = circular ? camera.k > 1 : zoomed !== null;

  const fractions = (event: { clientX: number; clientY: number }) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return { fx: 0.5, fy: 0.5, x: 0, y: 0 };
    return {
      fx: (event.clientX - box.left) / box.width,
      fy: (event.clientY - box.top) / box.height,
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    };
  };
  const itemUnder = (target: EventTarget | null): MapItem | null => {
    const id = (target as Element | null)?.closest?.('[data-id]')?.getAttribute('data-id');
    return (id && scene?.items.get(id)) || null;
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const { fx, fy } = fractions(event);
    zoomBy(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, fx, fy);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    suppressClick.current = false;
    drag.current = { x: event.clientX, y: event.clientY, camera, window: mapWindow, moved: false };
  };
  const onPointerMove = (event: PointerEvent) => {
    const start = drag.current;
    if (start && event.buttons === 1) {
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!start.moved) svgRef.current?.setPointerCapture?.(event.pointerId);
      start.moved = true;
      suppressClick.current = true;
      setHover(null);
      const box = svgRef.current?.getBoundingClientRect();
      if (!box || box.width === 0) return;
      if (circular)
        setCamera(panCamera(start.camera, stage.width, stage.height, dx / box.width, dy / box.height));
      else setZoomed(panWindow(start.window, length, -dx / box.width));
      return;
    }
    const item = itemUnder(event.target);
    const { x, y } = fractions(event);
    setHover(item ? { id: item.id, x, y } : null);
  };
  const onPointerUp = (event: PointerEvent) => {
    drag.current = null;
    svgRef.current?.releasePointerCapture?.(event.pointerId);
  };
  const onClick = (event: MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const item = itemUnder(event.target);
    if (item) pickItem(view, prefs, item);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const index = focused ? ordered.findIndex((item) => item.id === focused) : -1;
    const move = (to: number) => {
      const item = ordered[(to + ordered.length) % ordered.length];
      if (item) setFocused(item.id);
    };
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(index < 0 ? -1 : index - 1);
    else if ((event.key === 'Enter' || event.key === ' ') && focused) {
      const item = scene?.items.get(focused);
      if (item) pickItem(view, prefs, item);
    } else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP);
    else if (event.key === '-') zoomBy(1 / ZOOM_STEP);
    else if (event.key === '0') resetZoom();
    else if (event.key === 'Escape') setFocused(null);
    else return;
    event.preventDefault();
  };

  const tooltip = hover ? scene?.items.get(hover.id) : null;
  const focusedItem = focused ? scene?.items.get(focused) : null;
  const strandText = (item: MapItem) =>
    t(item.strand === -1 ? 'sv.map.strandReverse' : 'sv.map.strandForward');

  return (
    <PaneFrame title={t('sv.map.title')} hideLabel class="map-pane">
      <div class="pane-tools">
        <fieldset class="shape-switch">
          <legend class="visually-hidden">{t('sv.map.shape')}</legend>
          {(['linear', 'circular'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              class={(kind === 'circular') === circular ? 'icon-btn on' : 'icon-btn'}
              aria-pressed={(kind === 'circular') === circular}
              aria-label={t(kind === 'circular' ? 'sv.map.kindCircular' : 'sv.map.kindLinear')}
              title={t(kind === 'circular' ? 'sv.map.kindCircular' : 'sv.map.kindLinear')}
              onClick={() => {
                prefs.mapKind.value = kind;
                resetZoom();
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="btn-icon">
                <path
                  d={SHAPE_ICONS[kind]}
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          ))}
        </fieldset>
        {sites && (
          <label class="tool inline">
            <span class="field-label">{t('sv.map.sites')}</span>
            <select
              value={display}
              onChange={(event) => {
                prefs.siteDisplay.value = (event.currentTarget as HTMLSelectElement).value as SiteDisplay;
              }}
            >
              {SITE_DISPLAYS.map((option) => (
                <option key={option} value={option}>
                  {t(DISPLAY_KEYS[option])}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" class="export-button" disabled={!isZoomed} onClick={resetZoom}>
          {t('sv.map.zoomReset')}
        </button>
        {/* What is painted over the sequence is switched here, on the picture it is painted on. */}
        <LayerChips view={view} />
      </div>
      <div
        class="map-stage"
        ref={stage.ref}
        role="application"
        aria-roledescription={t('sv.map.title')}
        aria-label={t('sv.map.label', {
          name: record.name,
          length: length.toLocaleString(),
          topology: t(`topology.${record.topology}`),
        })}
        aria-describedby="sv-map-hint"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the map takes arrow keys to step through its elements
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {length === 0 || !scene ? (
          <p class="pane-empty">{t('sv.map.empty')}</p>
        ) : (
          <svg
            ref={svgRef}
            class="map-svg"
            data-export-name={`${record.name}-map`}
            width={stage.width}
            height={stage.height}
            viewBox={
              circular ? viewBoxOf(camera, stage.width, stage.height) : `0 0 ${stage.width} ${stage.height}`
            }
            aria-hidden="true"
            onWheel={onWheel}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setHover(null)}
            onClick={onClick}
          >
            {circular ? circularStatic : linearStatic}
            {circularScene ? (
              <CircularOverlay
                scene={circularScene}
                length={length}
                selection={selection}
                caret={caret}
                window={textWindow}
                highlight={highlight}
              />
            ) : (
              linearScene && (
                <LinearOverlay
                  scene={linearScene}
                  selection={selection}
                  caret={caret}
                  highlight={highlight}
                />
              )
            )}
          </svg>
        )}
        {tooltip && hover && (
          <div
            class="map-tooltip"
            role="tooltip"
            style={{ left: `${Math.min(hover.x + 14, stage.width - 190)}px`, top: `${hover.y + 14}px` }}
          >
            <b>{tooltip.title}</b>
            <span>{tooltip.detail}</span>
            <span>{t('sv.map.tipSpan', { span: tooltip.span })}</span>
            <span>{strandText(tooltip)}</span>
          </div>
        )}
        <span class="visually-hidden" role="status" aria-live="polite">
          {focusedItem ? `${focusedItem.title}, ${focusedItem.detail}, ${focusedItem.span}` : ''}
        </span>
      </div>
      {/* How the map works stays for a screen reader, which has no pointer to try it with; on screen it was a
          line of instructions under every map, read once and then in the way. */}
      <span class="visually-hidden" id="sv-map-hint">
        {t('sv.map.hint')}
      </span>
      {scene && scene.hiddenSites > 0 && (
        <p class="pane-note">{t('sv.map.hiddenSites', { count: scene.hiddenSites.toLocaleString() })}</p>
      )}
    </PaneFrame>
  );
}
