import { PROJECT_EXTENSION } from '../project/file';
import { whenSessionRestored } from '../project/session';
import { loadInputs, openProjectFrom } from './actions';

/**
 * The File Handling API: an installed GENE_OS is registered for `.geneos` files (see `file_handlers` in the
 * manifest), so the operating system shows them with the app's own icon and opens them here on a double click.
 * The browser delivers the files through `launchQueue` once, at start-up.
 */
interface LaunchParams {
  readonly files: readonly FileSystemFileHandle[];
}

interface LaunchWindow {
  launchQueue?: { setConsumer: (consumer: (params: LaunchParams) => void) => void };
}

/** True for a file the project reader should take, rather than the sequence readers. */
export const isProjectFile = (name: string) => name.toLowerCase().endsWith(PROJECT_EXTENSION);

/** A file the system opened with GENE_OS, with the handle that lets a genome tab reopen it next session. */
export interface LaunchedFile {
  readonly file: File;
  readonly handle: FileSystemFileHandle | null;
}

/**
 * Opens files that arrived as files, from the system or from a drop on the window: a `.geneos` project opens as
 * a workspace, everything else goes to the sequence readers.
 */
export async function openDroppedFiles(launched: readonly LaunchedFile[]): Promise<void> {
  for (const { file } of launched.filter(({ file }) => isProjectFile(file.name))) await openProjectFrom(file);
  const sequences = launched.filter(({ file }) => !isProjectFile(file.name));
  if (sequences.length > 0)
    await loadInputs(sequences.map(({ file, handle }) => ({ kind: 'file', file, handle })));
}

/** Listens for files the system opens with GENE_OS. Does nothing in a browser without the File Handling API. */
export function startLaunchHandler(): void {
  const queue = (window as unknown as LaunchWindow).launchQueue;
  if (!queue) return;
  queue.setConsumer((params) => {
    // The files are read straight away, because the handles belong to this launch; opening them waits for the
    // saved session, which reopens the last documents and would otherwise end up as the tab on screen.
    const files = Promise.all(params.files.map(async (handle) => ({ file: await handle.getFile(), handle })));
    void Promise.all([files, whenSessionRestored()]).then(([launched]) => openDroppedFiles(launched));
  });
}
