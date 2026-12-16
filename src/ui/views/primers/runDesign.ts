import type { Signal } from '@preact/signals';
import type { PrimerConditions, Span, Topology } from '../../../engine/types';
import { designForRegion } from './design';
import { type ConstraintInputs, type DesignState, toConstraints } from './state';

export interface RunDesignArgs {
  readonly seq: string;
  readonly topology: Topology;
  /** The region to amplify, 0-based half-open. */
  readonly region: Span;
  readonly inputs: ConstraintInputs;
  readonly conditions: PrimerConditions;
  readonly design: Signal<DesignState>;
  readonly pair: Signal<number | null>;
}

/** How long the "running" state shows before the design runs, so the button reacts before the work starts. */
const DEFER_MS = 30;

/**
 * Designs primer pairs for `region` and writes the outcome into the document's primer state. The design runs
 * after a short delay so the view paints "running" first. Both the Design button and a workspace proposal
 * go through here, so a proposal produces exactly what the button produces.
 */
export function runDesign(args: RunDesignArgs): void {
  const { seq, topology, region, inputs, conditions, design, pair } = args;
  design.value = { status: 'running' };
  pair.value = null;
  setTimeout(() => {
    const constraints = toConstraints(inputs, conditions);
    try {
      const pairs = designForRegion(seq, topology, region, constraints);
      design.value = { status: 'done', pairs, constraints, target: region };
      pair.value = pairs.length > 0 ? 0 : null;
    } catch (error) {
      design.value = { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
    }
  }, DEFER_MS);
}
