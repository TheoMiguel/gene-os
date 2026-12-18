export interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Space kept between the lit-up element and the card, and between the card and the window's edge. */
export const GAP = 14;
export const MARGIN = 12;

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Where the tour's card goes: in the middle of the window when it points at nothing, otherwise beside the
 * element on the first side with room for it (below, above, right, left), lined up with the element and kept
 * inside the window. An element too big to stand beside, such as a whole page, gets the card over its top.
 */
export function placeCard(target: Box | null, card: Size, viewport: Size): { top: number; left: number } {
  const maxLeft = viewport.width - card.width - MARGIN;
  const maxTop = viewport.height - card.height - MARGIN;
  if (!target) {
    return {
      top: clamp((viewport.height - card.height) / 2, MARGIN, maxTop),
      left: clamp((viewport.width - card.width) / 2, MARGIN, maxLeft),
    };
  }
  const bottom = target.top + target.height;
  const right = target.left + target.width;
  const alignedLeft = clamp(target.left, MARGIN, maxLeft);
  const alignedTop = clamp(target.top, MARGIN, maxTop);

  if (viewport.height - bottom - GAP >= card.height + MARGIN) return { top: bottom + GAP, left: alignedLeft };
  if (target.top - GAP >= card.height + MARGIN)
    return { top: target.top - GAP - card.height, left: alignedLeft };
  if (viewport.width - right - GAP >= card.width + MARGIN) return { top: alignedTop, left: right + GAP };
  if (target.left - GAP >= card.width + MARGIN)
    return { top: alignedTop, left: target.left - GAP - card.width };
  return {
    top: clamp(target.top + GAP, MARGIN, maxTop),
    left: clamp(target.left + (target.width - card.width) / 2, MARGIN, maxLeft),
  };
}
