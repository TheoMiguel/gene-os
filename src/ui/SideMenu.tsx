import { useEffect, useRef, useState } from 'preact/hooks';
import { SessionPersistence } from '../project/SessionPersistence';
import { documentName, workspace } from '../state/documents';
import { sfx, showNewSequence } from './actions';
import { t } from './i18n';
import { Logo } from './Logo';
import { SettingsFields } from './SettingsFields';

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
 * behind it stays visible without competing with it.
 */
export function SideMenu({ onClose }: { readonly onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [onClose]);

  return (
    <div class="menu-layer">
      <div class="menu-backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={panel} class="side-menu" role="dialog" aria-modal="true" aria-label={t('menu.label')}>
        <div class="menu-brand">
          <Logo size={30} />
          <span class="menu-brand-name">GENE_OS</span>
          <button type="button" class="menu-close" aria-label={t('menu.close')} onClick={onClose}>
            ×
          </button>
        </div>

        <h2 class="menu-heading">{t('menu.sequences')}</h2>
        <Documents onPick={onClose} />

        <div class="menu-session">
          <SessionPersistence />
        </div>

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
      </div>
    </div>
  );
}
