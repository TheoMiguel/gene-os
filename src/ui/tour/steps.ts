import type { MessageKey } from '../i18n';

/**
 * One stop of the guided tour: the part of the window it points at and what it says about it. A step with no
 * target is a card in the middle of the window, for the welcome and the goodbye.
 */
export interface TourStep {
  readonly id: string;
  /** CSS selector of the element to light up. A step whose element is not on screen is passed over. */
  readonly target?: string;
  readonly title: MessageKey;
  readonly body: MessageKey;
}

const step = (id: string, target?: string): TourStep => ({
  id,
  ...(target ? { target } : {}),
  title: `tour.${id}.title` as MessageKey,
  body: `tour.${id}.body` as MessageKey,
});

/** The start page, shown while no sequence is open: every way a sequence gets in. */
export const START_STEPS: readonly TourStep[] = [
  step('welcome'),
  step('paste', '[data-tour="paste"]'),
  step('files', '.paste-actions'),
  step('examples', '[data-tour="examples"]'),
  step('database', '[data-tour="database"]'),
];

/** The step between the two halves, whose Next opens an example so the workspace has something in it. */
export const BRIDGE_STEP: TourStep = step('bridge');

/** The workspace of an open sequence, from the top bar down to the status bar. */
export const WORKSPACE_STEPS: readonly TourStep[] = [
  step('menu', '#menu-button'),
  step('document', '.bar-doc'),
  step('tools', '.side-head .tool-row'),
  step('fold', '.map-fold'),
  step('map', '.side-map'),
  step('corner', '.map-corner'),
  step('reader', '.map-reader'),
  step('page', '.tool-panel'),
  step('windows', '.tool-panel .tile-head'),
  step('status', '.status-bar'),
];

export const FINISH_STEP: TourStep = step('finish', '#menu-button');

/**
 * The steps for where the user is now: the start page, a look at an example and then the workspace when no
 * sequence is open, or straight to the workspace when one is.
 */
export function tourSteps(sequenceOpen: boolean): readonly TourStep[] {
  return sequenceOpen
    ? [step('welcome'), ...WORKSPACE_STEPS, FINISH_STEP]
    : [...START_STEPS, BRIDGE_STEP, ...WORKSPACE_STEPS, FINISH_STEP];
}
