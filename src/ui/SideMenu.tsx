import { useEffect, useRef, useState } from 'preact/hooks';
import {
  type DocGroup,
  documentName,
  groupMembers,
  type WorkspaceDocument,
  workspace,
} from '../state/documents';
import { sfx, showNewSequence } from './actions';
import { t } from './i18n';
import { Logo } from './Logo';
import { SettingsFields } from './SettingsFields';
import { startTour } from './tour/state';

/** The sequence being moved, while a drag or a keyboard pick-up is going on. */
interface Moving {
  readonly id: string;
  /** True while it is held by the keyboard, which puts a "put it here" button on every other row. */
  readonly byKey: boolean;
}

interface RowProps {
  readonly doc: WorkspaceDocument;
  readonly moving: Moving | null;
  readonly setMoving: (moving: Moving | null) => void;
  readonly dropTarget: string | null;
  readonly setDropTarget: (id: string | null) => void;
  readonly onPick: () => void;
}

/**
 * One sequence in the menu. The row is a drag handle and a drop target at once: dropping a sequence on another
 * puts the two in a group. The grip beside the name does the same without a mouse — it picks the sequence up,
 * and every other row then offers to take it in.
 */
function DocRow({ doc, moving, setMoving, dropTarget, setDropTarget, onPick }: RowProps) {
  const activeId = workspace.activeId.value;
  const name = documentName(doc);
  const held = moving?.id === doc.id;
  const offering = moving?.byKey === true && moving.id !== doc.id;
  const classes = ['menu-doc'];
  if (doc.id === activeId) classes.push('active');
  if (doc.groupId !== null) classes.push('in-group');
  if (held) classes.push('moving');
  if (dropTarget === doc.id) classes.push('drop-target');

  return (
    <li
      class={classes.join(' ')}
      draggable
      onDragStart={(event) => {
        setMoving({ id: doc.id, byKey: false });
        event.dataTransfer?.setData('text/plain', doc.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      }}
      onDragEnd={() => {
        setMoving(null);
        setDropTarget(null);
      }}
      onDragOver={(event) => {
        if (!moving || moving.id === doc.id) return;
        event.preventDefault();
        setDropTarget(doc.id);
      }}
      onDragLeave={() => dropTarget === doc.id && setDropTarget(null)}
      onDrop={(event) => {
        event.preventDefault();
        const source = moving?.id ?? event.dataTransfer?.getData('text/plain') ?? '';
        setMoving(null);
        setDropTarget(null);
        if (source !== '' && source !== doc.id) {
          workspace.group(source, doc.id);
          sfx('panelOpen');
        }
      }}
    >
      <button
        type="button"
        class="menu-doc-grip"
        aria-label={t(held ? 'group.drop' : 'group.pick', { name })}
        title={t(held ? 'group.drop' : 'group.pick', { name })}
        onClick={() => setMoving(held ? null : { id: doc.id, byKey: true })}
      >
        <span aria-hidden="true">⠿</span>
      </button>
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
      {offering && moving && (
        <button
          type="button"
          class="menu-doc-drop"
          aria-label={t('group.dropOn', { name: nameOf(moving.id), target: name })}
          title={t('group.dropOn', { name: nameOf(moving.id), target: name })}
          onClick={() => {
            workspace.group(moving.id, doc.id);
            setMoving(null);
            sfx('panelOpen');
          }}
        >
          <span aria-hidden="true">↳</span>
        </button>
      )}
      {doc.groupId !== null && (
        <button
          type="button"
          class="menu-doc-take"
          aria-label={t('group.take', { name })}
          title={t('group.take', { name })}
          onClick={() => {
            sfx('click');
            workspace.ungroup(doc.id);
          }}
        >
          <span aria-hidden="true">⤴</span>
        </button>
      )}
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
    </li>
  );
}

/** The name of an open document, for a message about it. */
const nameOf = (id: string) => {
  const doc = workspace.documents.value.find((one) => one.id === id);
  return doc ? documentName(doc) : '';
};

/** A group and the sequences in it: one block in the menu, with the members listed under its name. */
function GroupBlock({
  group,
  members,
  rest,
}: {
  readonly group: DocGroup;
  readonly members: readonly WorkspaceDocument[];
  readonly rest: Omit<RowProps, 'doc'>;
}) {
  const { moving, setMoving, dropTarget, setDropTarget } = rest;
  const [confirming, setConfirming] = useState(false);
  const first = members[0];
  const count = members.length;
  return (
    <li
      class={dropTarget === group.id ? 'menu-group drop-target' : 'menu-group'}
      onDragOver={(event) => {
        if (!moving || moving.id === first?.id) return;
        event.preventDefault();
        setDropTarget(group.id);
      }}
      onDragLeave={() => dropTarget === group.id && setDropTarget(null)}
      onDrop={(event) => {
        event.preventDefault();
        const source = moving?.id ?? event.dataTransfer?.getData('text/plain') ?? '';
        setMoving(null);
        setDropTarget(null);
        if (first && source !== '' && source !== first.id) {
          workspace.group(source, first.id);
          sfx('panelOpen');
        }
      }}
    >
      {/* Closing a group closes several sequences at once, which no single × elsewhere does, so it asks first.
          The question takes the place of the group's name rather than opening a dialog over the menu. */}
      {confirming ? (
        <div class="menu-group-head confirming">
          <span class="menu-group-name">{t('group.confirmClose', { name: group.name, count })}</span>
          <button
            type="button"
            class="menu-group-confirm"
            onClick={() => {
              sfx('click');
              workspace.closeGroup(group.id);
            }}
          >
            {t('group.confirmYes')}
          </button>
          <button
            type="button"
            class="menu-group-cancel"
            onClick={() => {
              sfx('click');
              setConfirming(false);
            }}
          >
            {t('group.confirmNo')}
          </button>
        </div>
      ) : (
        <div class="menu-group-head">
          <span aria-hidden="true" class="menu-group-mark">
            ▤
          </span>
          <span class="menu-group-name">{group.name}</span>
          <span class="menu-group-count">{t('group.count', { count })}</span>
          <button
            type="button"
            class="menu-doc-close"
            aria-label={t('group.closeAll', { name: group.name, count })}
            onClick={() => {
              sfx('panelOpen');
              setConfirming(true);
            }}
          >
            ×
          </button>
        </div>
      )}
      <ul class="menu-group-list" aria-label={t('group.row', { name: group.name, count })}>
        {members.map((doc) => (
          <DocRow key={doc.id} doc={doc} {...rest} />
        ))}
      </ul>
    </li>
  );
}

/**
 * One row per open sequence, the groups they are in, and the button that opens a new one. The menu is where
 * documents are chosen, and where they are put together: a sequence dropped on another makes a group of the two.
 */
function Documents({ onPick }: { readonly onPick: () => void }) {
  const docs = workspace.documents.value;
  const groups = workspace.groups.value;
  const [moving, setMoving] = useState<Moving | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const rest = { moving, setMoving, dropTarget, setDropTarget, onPick };

  // A group is drawn once, where its first member sits; its other members are drawn inside it.
  const drawn = new Set<string>();
  const rows = docs.flatMap((doc) => {
    if (doc.groupId === null) return [<DocRow key={doc.id} doc={doc} {...rest} />];
    if (drawn.has(doc.groupId)) return [];
    drawn.add(doc.groupId);
    const group = groups.find((one) => one.id === doc.groupId);
    if (!group) return [<DocRow key={doc.id} doc={doc} {...rest} />];
    return [<GroupBlock key={group.id} group={group} members={groupMembers(docs, group.id)} rest={rest} />];
  });

  return (
    <div class="menu-docs">
      <ul class="menu-doc-list">{rows}</ul>
      {docs.length > 1 && <p class="menu-hint">{t('group.hint')}</p>}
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
