import { DICTIONARIES } from '../i18n';
import { GAP, MARGIN, placeCard } from './place';
import { startTourOnFirstVisit, TOUR_SEEN_KEY, tourOpen, tourSeen } from './state';
import { tourSteps } from './steps';

const viewport = { width: 1440, height: 900 };
const card = { width: 340, height: 180 };

describe('placeCard', () => {
  it('centres the card when it points at nothing', () => {
    expect(placeCard(null, card, viewport)).toEqual({ top: 360, left: 550 });
  });

  it('puts the card below an element with room under it, lined up with its left edge', () => {
    expect(placeCard({ top: 10, left: 200, width: 100, height: 40 }, card, viewport)).toEqual({
      top: 50 + GAP,
      left: 200,
    });
  });

  it('puts the card above an element at the bottom of the window', () => {
    const target = { top: 860, left: 0, width: 1440, height: 40 };
    expect(placeCard(target, card, viewport)).toEqual({ top: 860 - GAP - 180, left: MARGIN });
  });

  it('puts the card beside a tall element', () => {
    const target = { top: 60, left: 0, width: 560, height: 800 };
    expect(placeCard(target, card, viewport)).toEqual({ top: 60, left: 560 + GAP });
  });

  it('keeps the card inside the window over an element that fills it', () => {
    const place = placeCard({ top: 0, left: 0, width: 1440, height: 900 }, card, viewport);
    expect(place.left).toBeGreaterThanOrEqual(MARGIN);
    expect(place.top).toBeGreaterThanOrEqual(MARGIN);
    expect(place.left + card.width).toBeLessThanOrEqual(viewport.width - MARGIN);
  });
});

describe('tourSteps', () => {
  it('starts on the start page and opens an example when no sequence is open', () => {
    const ids = tourSteps(false).map((step) => step.id);
    expect(ids.slice(0, 2)).toEqual(['welcome', 'paste']);
    expect(ids.indexOf('bridge')).toBeLessThan(ids.indexOf('menu'));
    expect(ids.at(-1)).toBe('finish');
  });

  it('goes straight to the workspace when a sequence is open', () => {
    const ids = tourSteps(true).map((step) => step.id);
    expect(ids).not.toContain('paste');
    expect(ids).not.toContain('bridge');
    expect(ids).toContain('map');
  });

  it('has words for every step in every language', () => {
    for (const step of tourSteps(false)) {
      for (const dictionary of Object.values(DICTIONARIES)) {
        expect(dictionary[step.title], step.title).toBeTruthy();
        expect(dictionary[step.body], step.body).toBeTruthy();
      }
    }
  });
});

describe('first visit', () => {
  const memory = (initial: Record<string, string> = {}) => {
    const data = { ...initial };
    return {
      getItem: (key: string) => data[key] ?? null,
      setItem: (key: string, value: string) => {
        data[key] = value;
      },
    };
  };

  afterEach(() => {
    tourOpen.value = false;
  });

  it('starts the tour on a first visit', () => {
    startTourOnFirstVisit(memory());
    expect(tourOpen.value).toBe(true);
  });

  it('does not start it again once it has been seen', () => {
    const storage = memory({ [TOUR_SEEN_KEY]: 'done' });
    expect(tourSeen(storage)).toBe(true);
    startTourOnFirstVisit(storage);
    expect(tourOpen.value).toBe(false);
  });
});
