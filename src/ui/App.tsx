import { useEffect, useState } from 'preact/hooks';
import { saveProject } from '../project/file';
import { SessionPersistence } from '../project/SessionPersistence';
import { workspace } from '../state/documents';
import { settings } from '../state/settings';
import { redo, undo } from '../state/view';
import {
  closeActiveDocument,
  loadInputs,
  openExportPanel,
  openFilesFromPicker,
  sfx,
  showNewSequence,
} from './actions';
import { unlockAudio } from './audio/sounds';
import { Background } from './backgrounds/Background';
import { DocumentView } from './DocumentView';
import { reportSave } from './export/feedback';
import { GroupAskDialog } from './GroupAskDialog';
import { GenomeView } from './genome/GenomeView';
import { Header } from './Header';
import { t } from './i18n';
import { startLaunchHandler } from './launchFiles';
import { NewSequenceView } from './NewSequenceView';
import { SideMenu } from './SideMenu';
import { shortcuts } from './shortcuts';
import { StatusBar } from './studio/StatusBar';
import { tourOpen } from './tour/state';
import { Tour } from './tour/Tour';

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

interface HandleItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
}

/** The file handle of a dropped item, in browsers with the File System Access API. */
async function handleOf(item: DataTransferItem): Promise<FileSystemFileHandle | null> {
  try {
    const handle = await (item as HandleItem).getAsFileSystemHandle?.();
    return handle?.kind === 'file' ? (handle as FileSystemFileHandle) : null;
  } catch {
    return null;
  }
}

/** True while files are dragged over the window; dropping them opens each one (spec 3.5). */
function useWindowFileDrop(): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      // Handles must be asked for during the drop event; they let a genome tab reopen its file next session.
      const handles = [...(event.dataTransfer?.items ?? [])]
        .filter((item) => item.kind === 'file')
        .map((item) => handleOf(item));
      void Promise.all(handles).then((found) =>
        loadInputs(files.map((file, i) => ({ kind: 'file', file, handle: found[i] ?? null }))),
      );
    };
    window.addEventListener('dragenter', over);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', over);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return dragging;
}

function useAppShortcuts(): void {
  useEffect(() => {
    const detach = [
      shortcuts.on('newTab', showNewSequence),
      shortcuts.on('closeTab', closeActiveDocument),
      shortcuts.on('openFile', () => void openFilesFromPicker()),
      shortcuts.on('undo', () => void undo()),
      shortcuts.on('redo', () => void redo()),
      shortcuts.on('redoAlt', () => void redo()),
      shortcuts.on('export', openExportPanel),
      shortcuts.on('save', () => void saveProject().then(reportSave)),
    ];
    const onKeyDown = (event: KeyboardEvent) => shortcuts.handle(event);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      for (const off of detach) off();
    };
  }, []);
}

/** Files the system opened with GENE_OS arrive once, at start-up, through the File Handling API. */
function useLaunchedFiles(): void {
  useEffect(startLaunchHandler, []);
}

/** Browsers allow audio only after a user gesture, so the first pointer or key press starts it. */
function useAudioUnlock(): void {
  useEffect(() => {
    const detach = () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    const unlock = () => {
      unlockAudio();
      detach();
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return detach;
  }, []);
}

/** The application shell: background, header, the active view, settings and the drop overlay. */
/** Keeps a panel in the page while it plays its closing animation. */
function useClosable(open: boolean, ms: number): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const timer = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(timer);
  }, [open, ms]);
  return { mounted, closing: mounted && !open };
}

/** How long the menu's closing animation runs, in step with `.menu-layer.closing` in app.css. */
const MENU_CLOSE_MS = 180;

export function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useClosable(menuOpen, MENU_CLOSE_MS);
  const dragging = useWindowFileDrop();
  useAppShortcuts();
  useAudioUnlock();
  useLaunchedFiles();

  const { background, palette, luminosity } = settings.value;
  const activeDoc = workspace.activeDocument.value;

  const toggleMenu = (open: boolean) => {
    setMenuOpen(open);
    sfx(open ? 'panelOpen' : 'panelClose');
  };

  return (
    <>
      <Background scene={background} themeKey={`${palette}/${luminosity}`} />
      {/* Mounted once, at the root: mounting it anywhere that comes and goes would restore the saved session
          again every time it appeared, re-opening documents the user had closed. */}
      <SessionPersistence />
      <div class="app-shell">
        <Header menuOpen={menuOpen} onToggleMenu={() => toggleMenu(!menuOpen)} />
        <main class="workspace">
          {activeDoc?.kind === 'sequence' && <DocumentView key={activeDoc.id} doc={activeDoc} />}
          {activeDoc?.kind === 'genome' && <GenomeView key={activeDoc.id} doc={activeDoc} />}
          {!activeDoc && <NewSequenceView />}
        </main>
        <StatusBar />
      </div>
      {menu.mounted && <SideMenu onClose={() => toggleMenu(false)} closing={menu.closing} />}
      {/* Always mounted: while it is in the page, a file with many sequences can ask how it should open. */}
      <GroupAskDialog />
      {tourOpen.value && <Tour />}
      {dragging && (
        <div class="drop-overlay" aria-hidden="true">
          <div class="bracket-box drop-overlay-box">
            <div class="bracket-inner" />
            {t('newSeq.dropOverlay')}
          </div>
        </div>
      )}
    </>
  );
}
