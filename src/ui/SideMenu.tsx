import { useEffect, useRef, useState } from 'preact/hooks';
import { documentName, workspace } from '../state/documents';
import { sfx, showNewSequence } from './actions';
import { t } from './i18n';
import { Logo } from './Logo';
import { SettingsFields } from './SettingsFields';
import { startTour } from './tour/state';

/** One row per open sequence, and the button that opens a new one. The menu is where documents are chosen. */
function Documents({ onPick }: { readonly onPick: () => void }) {
  const docs = workspace.documents.value;
  const activeId = workspace.activeId.value;
  return (
    <div class="menu-docs">
      {docs.map((doc) => {
        const name = documentName(doc);
        return (
          <div key={doc.id} class={doc.id === activeId ? 'menu-doc active' : 'menu-doc'}>
            <button
              type="button"
              class="menu-doc-name"
              aria-current={doc.id === activeId ? 'page' : undefined}
              onClick={() => {
                if (doc.id !== activeId) sfx('tab');
                workspace.activate(doc.id);
                onPick();
              }}
            >
              {name}
            </button>
            <button
              type="button"
              class="menu-doc-close"
              aria-label={t('header.closeTab', { name })}
              onClick={() => {
                sfx('click');
                workspace.close(doc.id);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
      <button
        type="button"
        class="menu-new"
        onClick={() => {
          showNewSequence();
          onPick();
        }}
      >
        + {t('header.newSequence')}
      </button>
    </div>
  );
}

/**
 * The side menu the logo opens: the app's name, the open sequences with the button for a new one, and the
 * settings, folded away until they are wanted. It covers the workspace with a blurred backdrop, so what is
 * behind it stays visible without competing with it. The logo is also the way out: it sits where the button
 * that opened the menu was, so a second click on the same spot closes it.
 */
export function SideMenu({ onClose, closing }: { readonly onClose: () => void; readonly closing?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Once, on the way in: remember what had the focus, then take it. `onClose` changes identity on every
  // render of the shell, so this must not depend on it, or the menu would call itself the opener.
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The menu stays in the page while it slides out. From the moment it starts leaving it is a picture of a
  // menu: it answers no keys, takes no clicks, and the button that opened it has the focus back.
  useEffect(() => {
    if (closing) opener.current?.focus();
  }, [closing]);

  return (
    <div class={closing ? 'menu-layer closing' : 'menu-layer'} aria-hidden={closing ? 'true' : undefined}>
      <div class="menu-backdrop" onClick={closing ? undefined : onClose} aria-hidden="true" />
      <div
        ref={panel}
        class="side-menu"
        {...(closing ? {} : { role: 'dialog', 'aria-modal': 'true', 'aria-label': t('menu.label') })}
      >
        <button type="button" class="menu-brand" aria-label={t('menu.close')} onClick={onClose}>
          <Logo size={30} />
          <span class="menu-brand-name">GENE_OS</span>
          <span class="menu-close" aria-hidden="true">
            ×
          </span>
        </button>

        <h2 class="menu-heading">{t('menu.sequences')}</h2>
        <Documents onPick={onClose} />

        <button
          type="button"
          class="menu-section-head"
          aria-expanded={settingsOpen}
          onClick={() => {
            setSettingsOpen(!settingsOpen);
            sfx(settingsOpen ? 'panelClose' : 'panelOpen');
          }}
        >
          <span aria-hidden="true">{settingsOpen ? '▾' : '▸'}</span>
          {t('settings.title')}
        </button>
        {settingsOpen && <SettingsFields />}

        <button
          type="button"
          class="menu-section-head menu-tour"
          onClick={() => {
            onClose();
            startTour();
          }}
        >
          <span aria-hidden="true">?</span>
          {t('tour.start')}
        </button>
      </div>
    </div>
  );
}
