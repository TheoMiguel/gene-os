import type { ComponentChildren } from 'preact';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';

/**
 * Set while the summary's sections are rendered inside the tool's windows: the window's own title bar carries the
 * heading, so each section drops its bracket and heading and contributes its body alone.
 */
export const BareSections = createContext(false);

/** A bracketed section of the summary. `actions` sit at the right of the heading. */
export function Section({
  id,
  title,
  actions,
  children,
}: {
  /** Stable slug for the heading's DOM id, which labels the section. */
  readonly id: string;
  readonly title: string;
  readonly actions?: ComponentChildren;
  readonly children: ComponentChildren;
}) {
  const bare = useContext(BareSections);
  if (bare) {
    return (
      <div class="summary-section bare">
        {actions && <div class="summary-section-actions">{actions}</div>}
        {children}
      </div>
    );
  }
  const headingId = `summary-section-${id}`;
  return (
    <section class="bracket-box summary-section" aria-labelledby={headingId}>
      <div class="bracket-inner" />
      <header class="summary-section-head">
        <h2 class="stage-title" id={headingId}>
          {title}
        </h2>
        {actions && <div class="summary-section-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}
