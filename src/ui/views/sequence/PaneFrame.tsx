import type { ComponentChildren } from 'preact';

interface PaneFrameProps {
  /** Section number shown before the title, as in the other views. Left out, the label is the title alone. */
  readonly index?: string;
  readonly title: string;
  readonly class?: string;
  readonly children: ComponentChildren;
}

/** A corner-bracket box with a numbered label, which holds one pane and scrolls inside itself. */
export function PaneFrame({ index, title, class: extra, children }: PaneFrameProps) {
  return (
    <section class={`bracket-box seq-pane${extra ? ` ${extra}` : ''}`} aria-label={title}>
      <div class="bracket-inner" />
      <h2 class="stage-label pane-label">{index ? `${index} // ${title}` : title}</h2>
      {children}
    </section>
  );
}
