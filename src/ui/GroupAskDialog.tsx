import { useEffect, useRef } from 'preact/hooks';
import { groupAsk, listenForGroupAsk, sfx } from './actions';
import { t } from './i18n';

/**
 * The question a file with many sequences raises: should they open as one group, with their own tabs in the top
 * bar, or as sequences side by side? It is asked before anything opens, so the answer decides how the workspace
 * ends up rather than being a tidy-up afterwards. Escape, or the backdrop, means separately.
 */
export function GroupAskDialog() {
  const ask = groupAsk.value;
  const panel = useRef<HTMLDivElement>(null);

  // While this is in the page, loading a file can ask. Unmounting answers any open question with "separately",
  // so a load never waits for a dialog that has gone.
  useEffect(() => {
    listenForGroupAsk(true);
    return () => listenForGroupAsk(false);
  }, []);

  useEffect(() => {
    if (ask) panel.current?.querySelector<HTMLElement>('button')?.focus();
  }, [ask]);

  if (!ask) return null;
  const answer = (asGroup: boolean) => {
    sfx(asGroup ? 'panelOpen' : 'click');
    ask.answer(asGroup);
  };

  return (
    <div class="compare-layer">
      <div class="compare-backdrop" onClick={() => answer(false)} aria-hidden="true" />
      <div
        ref={panel}
        class="bracket-box compare-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-ask-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') answer(false);
        }}
      >
        <div class="bracket-inner" />
        <h2 class="lib-title" id="group-ask-title">
          {t('group.ask.title')}
        </h2>
        <p class="export-hint">
          {t('group.ask.body', { source: ask.source, count: ask.count.toLocaleString() })}
        </p>
        <div class="compare-actions">
          <button type="button" class="primary-btn" onClick={() => answer(true)}>
            {t('group.ask.group')}
          </button>
          <button type="button" class="secondary" onClick={() => answer(false)}>
            {t('group.ask.apart')}
          </button>
        </div>
      </div>
    </div>
  );
}
