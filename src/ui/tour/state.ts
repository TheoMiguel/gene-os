import { signal } from '@preact/signals';
import { browserStorage, type KeyValueStorage } from '../../state/settings';

/** Set once the user has finished or skipped the tour, so it starts by itself only on the first visit. */
export const TOUR_SEEN_KEY = 'gene-os.tour.v1';

/** True while the tour is on screen. */
export const tourOpen = signal(false);

export function tourSeen(storage: KeyValueStorage | null = browserStorage()): boolean {
  try {
    return storage?.getItem(TOUR_SEEN_KEY) === 'done';
  } catch {
    return false;
  }
}

function markSeen(storage: KeyValueStorage | null = browserStorage()): void {
  try {
    storage?.setItem(TOUR_SEEN_KEY, 'done');
  } catch {
    // Private mode or quota: the tour may simply show again next visit.
  }
}

export function startTour(): void {
  tourOpen.value = true;
}

/** Closes the tour, finished or skipped; either way it does not start by itself again. */
export function endTour(): void {
  tourOpen.value = false;
  markSeen();
}

/** Starts the tour on a first visit. */
export function startTourOnFirstVisit(storage: KeyValueStorage | null = browserStorage()): void {
  if (!tourSeen(storage)) startTour();
}
