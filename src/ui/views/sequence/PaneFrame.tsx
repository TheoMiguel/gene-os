import type { ComponentChildren } from 'preact';

interface PaneFrameProps {
  readonly title: string;
  readonly class?: string;
  readonly children: ComponentChildren;
}

/** A corner-bracket box with a label, which holds one pane and scrolls inside itself. */
export function PaneFrame({ title, class: extra, children }: PaneFrameProps) {
  return (
    <section class={`bracket-box seq-pane${extra ? ` ${extra}` : ''}`} aria-label={title}>
      <div class="bracket-inner" />
      <h2 class="stage-label pane-label">{title}</h2>
      {children}
    </section>
  );
}
