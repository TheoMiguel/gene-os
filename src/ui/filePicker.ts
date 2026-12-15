/** File extensions the new-sequence view offers in the picker (spec 3.5). */
export const SEQUENCE_EXTENSIONS = [
  '.fasta',
  '.fa',
  '.fna',
  '.gz',
  '.bgz',
  '.ffn',
  '.faa',
  '.gb',
  '.gbk',
  '.genbank',
  '.embl',
  '.dna',
  '.ab1',
  '.abi',
  '.txt',
  '.seq',
] as const;

interface FileSystemAccessWindow {
  showOpenFilePicker?: (options: {
    multiple: boolean;
    excludeAcceptAllOption: boolean;
    types: { description: string; accept: Record<string, readonly string[]> }[];
  }) => Promise<FileSystemFileHandle[]>;
}

/** A picked file, with its handle where the browser gives one, so a genome tab can reopen it later. */
export interface PickedFile {
  readonly file: File;
  readonly handle: FileSystemFileHandle | null;
}

function pickWithInput(multiple: boolean): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = SEQUENCE_EXTENSIONS.join(',');
    input.addEventListener(
      'change',
      () => resolve([...(input.files ?? [])].map((file) => ({ file, handle: null }))),
      { once: true },
    );
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}

/**
 * Asks the user for sequence files. Uses the File System Access API where the browser has it, else a file
 * input. Resolves to an empty list when the user cancels. Call it from a user gesture. `typeLabel` names
 * the file type in the system dialog.
 */
export async function pickSequenceFiles(typeLabel: string, multiple = true): Promise<PickedFile[]> {
  const picker = (window as FileSystemAccessWindow).showOpenFilePicker;
  if (!picker) return pickWithInput(multiple);
  try {
    const handles = await picker.call(window, {
      multiple,
      excludeAcceptAllOption: false,
      types: [{ description: typeLabel, accept: { 'application/octet-stream': SEQUENCE_EXTENSIONS } }],
    });
    return Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return [];
    throw error;
  }
}
