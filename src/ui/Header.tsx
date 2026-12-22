import { useEffect, useRef } from 'preact/hooks';
import { formatBytes } from '../genome/format';
import { documentName, groupMembers, type WorkspaceDocument, workspace } from '../state/documents';
import { viewOf } from '../state/view';
import { sfx } from './actions';
import { t } from './i18n';
import { Logo } from './Logo';
import { rangeLabel } from './studio/suggest';
import { eventTabIndex, nextTabIndex } from './tablist';

/** DOM id of the button that opens the side menu, which labels the workspace panel. */
export const docTabId = (_docId: string) => 'menu-button';
export const WORKSPACE_PANEL_ID = 'workspace-panel';

/** The open sequence's name and what it is: length, topology and alphabet. */
function DocumentLine() {
  const doc = workspace.activeDocument.value;
  if (!doc) return <span class="bar-empty">{t('studio.noDocument')}</span>;
  if (doc.kind === 'genome') {
    const compression = doc.index ? t(`genome.compression.${doc.index.compression}`) : null;
    return (
      <>
        <h1 class="doc-title">{documentName(doc)}</h1>
        <span class="doc-meta">
          {[t('genome.kind'), formatBytes(doc.file.size), compression].filter(Boolean).join(' · ')}
        </span>
      </>
    );
  }
  const { record } = doc;
  const protein = record.alphabet === 'protein';
  const selection = viewOf(doc.id).selection.value;
  // The accession is how a record is cited, so it belongs with the name rather than buried in the summary.
  const accession = (record.metadata.accession ?? '').trim();
  return (
    <>
      <h1 class="doc-title">
        {record.name}
        {accession !== '' && <span class="doc-accession">{accession}</span>}
      </h1>
      <span class="doc-meta">
        {t(protein ? 'align.what.residues' : 'doc.length', { length: record.seq.length.toLocaleString() })}
        {protein ? '' : ` · ${t(`topology.${record.topology}`)}`} · {t(`alphabet.${record.alphabet}`)}
      </span>
      {selection && (
        <button
          type="button"
          class="canvas-selection"
          title={t('studio.clearSelection')}
          onClick={() => viewOf(doc.id).clearSelection()}
        >
          {t('studio.selectionChip', {
            range: rangeLabel(selection),
            length: (selection.end - selection.start).toLocaleString(),
          })}
          <span aria-hidden="true"> ×</span>
        </button>
      )}
    </>
  );
}

/**
 * The sequences of a group, as tabs: the whole group is reachable from the bar, and the one that is open shows
 * its details beside them. Documents on their own have no strip, since there would be one tab in it.
 */
function GroupTabs() {
  const doc = workspace.activeDocument.value;
  if (!doc || doc.groupId === null) return null;
  const group = workspace.groups.value.find((one) => one.id === doc.groupId);
  if (!group) return null;
  return (
    <TabStrip name={group.name} members={groupMembers(workspace.documents.value, group.id)} openId={doc.id} />
  );
}

function TabStrip({
  name: groupName,
  members,
  openId,
}: {
  readonly name: string;
  readonly members: readonly WorkspaceDocument[];
  readonly openId: string;
}) {
  const strip = useRef<HTMLDivElement>(null);

  // A long group scrolls sideways, so the sequence that was just opened — from the menu, or with the keyboard —
  // is brought into the strip rather than left off its end.
  useEffect(() => {
    const open = strip.current?.querySelector('[aria-selected="true"]');
    // Guarded: not every environment the tests run in has scrolling.
    open?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [openId]);

  const move = (event: KeyboardEvent) => {
    const next = nextTabIndex(event.key, eventTabIndex(event), members.length);
    if (next === null) return;
    event.preventDefault();
    const target = members[next];
    if (!target) return;
    workspace.activate(target.id);
    sfx('tab');
    const strip = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]');
    strip[next]?.focus();
  };

  return (
    <div
      ref={strip}
      class="bar-tabs"
      role="tablist"
      aria-label={t('group.tabs', { name: groupName })}
      onKeyDown={move}
    >
      {members.map((member, index) => {
        const name = documentName(member);
        const open = member.id === openId;
        return (
          <div key={member.id} class={open ? 'bar-tab open' : 'bar-tab'} role="presentation">
            <button
              type="button"
              role="tab"
              data-index={index}
              aria-selected={open}
              tabIndex={open ? 0 : -1}
              class="bar-tab-name"
              title={name}
              onClick={() => {
                if (!open) sfx('tab');
                workspace.activate(member.id);
              }}
            >
              {name}
            </button>
            <button
              type="button"
              class="bar-tab-close"
              aria-label={t('header.closeTab', { name })}
              onClick={() => {
                sfx('click');
                workspace.close(member.id);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The top bar: the logo, which is the button for the side menu, and then the open sequence itself — its name,
 * its size and what is selected. The tabs, the settings and the exports moved out of here, so the bar says
 * what the user is working on rather than what the app can do.
 */
export function Header({ menuOpen, onToggleMenu }: { menuOpen: boolean; onToggleMenu: () => void }) {
  return (
    <header class="top-bar">
      <button
        type="button"
        id="menu-button"
        class={menuOpen ? 'menu-btn active' : 'menu-btn'}
        aria-label={t('menu.open')}
        title={t('menu.open')}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={onToggleMenu}
      >
        <Logo size={26} />
      </button>
      <div class="bar-divider" />
      <div class="bar-doc">
        <DocumentLine />
      </div>
      <GroupTabs />
    </header>
  );
}
