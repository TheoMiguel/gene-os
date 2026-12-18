import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { workspace } from '../../state/documents';
import { sfx } from '../actions';
import { t } from '../i18n';
import { openPreset } from '../views/libraries/ExamplePresets';
import { type Box, placeCard } from './place';
import { endTour } from './state';
import { type TourStep, tourSteps } from './steps';
import './tour.css';

/** Room left around the lit-up element, so its border is not cut by the edge of the light. */
const PAD = 6;
/** How long a step waits for its element to appear (a page that is still opening) before it is passed over. */
const WAIT_FRAMES = 30;
/** The example the tour opens when no sequence is open, so the workspace has something to show. */
const EXAMPLE_ID = 'puc19';

const sameBox = (a: Box | null, b: Box | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height);

function boxOf(element: Element): Box | null {
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return {
    top: rect.top - PAD,
    left: rect.left - PAD,
    width: rect.width + PAD * 2,
    height: rect.height + PAD * 2,
  };
}

/** The element a step points at, if it is on screen. */
function findTarget(step: TourStep): Element | null {
  if (!step.target) return null;
  const element = document.querySelector(step.target);
  return element && boxOf(element) ? element : null;
}

/**
 * The guided tour: the window dims, the part being described stays lit, and a card beside it says what it is
 * for. Next, Back and Skip move through it, as do the arrow keys and Escape. A step whose part is not on screen
 * (a map that is folded, a protein with no map) is passed over rather than pointing at nothing.
 */
export function Tour() {
  // Chosen once, when the tour opens: where the user is decides whether it starts on the start page.
  const [steps] = useState(() => {
    if (workspace.activeDocument.value?.kind === 'genome') workspace.showNewSequence();
    return tourSteps(workspace.activeSequence.value !== null);
  });
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [box, setBox] = useState<Box | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cardSize, setCardSize] = useState({ width: 340, height: 180 });
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);

  const step = steps[index];
  const last = index === steps.length - 1;

  const go = (to: number) => {
    if (to < 0) return;
    if (to >= steps.length) {
      sfx('panelClose');
      endTour();
      return;
    }
    sfx('click');
    setDirection(to < index ? -1 : 1);
    setReady(false);
    setIndex(to);
  };

  const forward = async () => {
    if (busy) return;
    if (step?.id === 'bridge' && workspace.activeSequence.value === null) {
      setBusy(true);
      await openPreset(EXAMPLE_ID);
      setBusy(false);
    }
    go(index + 1);
  };

  // Find the step's element, giving a page that is still opening a moment to draw it, then follow it with the
  // light every frame: windows move, the map unfolds and the page scrolls while the tour is open.
  useEffect(() => {
    if (!step) return;
    let frame = 0;
    let waited = 0;
    let element: Element | null = null;
    let shown: Box | null = null;
    const tick = () => {
      if (step.target && !element) {
        element = findTarget(step);
        if (!element) {
          if (++waited > WAIT_FRAMES) {
            const skip = index + direction;
            if (skip < 0) setDirection(1);
            else if (skip >= steps.length) endTour();
            else setIndex(skip);
            return;
          }
          frame = requestAnimationFrame(tick);
          return;
        }
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      const current = element ? boxOf(element) : null;
      if (!sameBox(current, shown)) {
        shown = current;
        setBox(current);
      }
      setReady(true);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [step, index, direction, steps.length]);

  // The card's size decides where it fits, so it is measured after each step is drawn.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    if (width !== cardSize.width || height !== cardSize.height) setCardSize({ width, height });
  });

  useEffect(() => {
    if (ready) next.current?.focus();
  }, [ready, index]);

  // The tour has the keyboard while it is open, so the workspace's own shortcuts wait.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') endTour();
      else if (event.key === 'ArrowRight') void forward();
      else if (event.key === 'ArrowLeft') go(index - 1);
      else if (event.key !== 'Tab' && event.key !== 'Enter' && event.key !== ' ') return;
      if (event.key === 'Tab') {
        // Keep the focus on the card's own buttons.
        const buttons = [...(card.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const to = (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        buttons[to]?.focus();
        event.preventDefault();
      }
      event.stopPropagation();
      if (event.key !== 'Enter' && event.key !== ' ') event.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!step) return null;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const position = placeCard(step.target ? box : null, cardSize, viewport);
  const shown = ready && (!step.target || box !== null);

  return (
    <div class="tour-layer">
      <div class="tour-blocker" aria-hidden="true" />
      {step.target && box ? (
        <div
          class="tour-light"
          aria-hidden="true"
          style={{
            top: `${box.top}px`,
            left: `${box.left}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
          }}
        />
      ) : (
        <div class="tour-shade" aria-hidden="true" />
      )}
      <div
        ref={card}
        class={shown ? 'tour-card' : 'tour-card hidden'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={{ top: `${position.top}px`, left: `${position.left}px` }}
      >
        <div class="tour-count">{t('tour.count', { step: index + 1, total: steps.length })}</div>
        <h2 class="tour-title" id="tour-title">
          {t(step.title)}
        </h2>
        <p class="tour-body" id="tour-body">
          {t(step.body)}
        </p>
        <div class="tour-progress" aria-hidden="true">
          <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <div class="tour-actions">
          {!last && (
            <button type="button" class="tour-skip" onClick={endTour}>
              {t('tour.skip')}
            </button>
          )}
          <span class="tour-spacer" />
          {index > 0 && (
            <button type="button" class="secondary" onClick={() => go(index - 1)}>
              {t('tour.back')}
            </button>
          )}
          <button ref={next} type="button" class="primary-btn" disabled={busy} onClick={() => void forward()}>
            {busy
              ? t('tour.opening')
              : last
                ? t('tour.done')
                : step.id === 'bridge'
                  ? t('tour.openExample')
                  : t('tour.next')}
          </button>
        </div>
      </div>
    </div>
  );
}
