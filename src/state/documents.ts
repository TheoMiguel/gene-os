import { computed, signal } from '@preact/signals';
import type { SeqRecord } from '../engine/types';
import type { FileIdentity, GenomeIndex } from '../genome/types';

/** Analysis sub-tabs of an open sequence, in display order (spec 3.4). */
export const ANALYSIS_TABS = [
  'summary',
  'sequence',
  'proteins',
  'primers',
  'digest',
  'features',
  'search',
  'codons',
  'alignment',
  'cloning',
  'libraries',
  'export',
] as const;
export type AnalysisTab = (typeof ANALYSIS_TABS)[number];

/** Tools that work on nucleotides only: primers, enzymes, codons and cloning have nothing to do on a protein. */
export const NUCLEOTIDE_TABS: readonly AnalysisTab[] = ['primers', 'digest', 'codons', 'cloning'];

/** True when `tab` applies to `record`. */
export const tabAvailable = (record: SeqRecord, tab: AnalysisTab): boolean =>
  record.alphabet !== 'protein' || !NUCLEOTIDE_TABS.includes(tab);

/** An open sequence: the record plus the view state that belongs to its header tab. */
export interface SeqDocument {
  readonly kind: 'sequence';
  readonly id: string;
  readonly record: SeqRecord;
  readonly activeTab: AnalysisTab;
}

/** The tool a document shows: its chosen one, or Summary when that tool does not apply to the record. */
export const shownTab = (doc: SeqDocument): AnalysisTab =>
  tabAvailable(doc.record, doc.activeTab) ? doc.activeTab : 'summary';

/**
 * A genome file in large-file mode: its index, never its sequence. The file itself stays on the user's disk; the
 * session keeps the index and, where the browser allows, a handle to reopen the file.
 */
export interface GenomeDocument {
  readonly kind: 'genome';
  readonly id: string;
  readonly file: FileIdentity;
  /** Null while the first pass over the file builds it. */
  readonly index: GenomeIndex | null;
  /** The file's handle where the browser has the File System Access API. */
  readonly handle: FileSystemFileHandle | null;
}

/** Everything a header tab can hold. */
export type WorkspaceDocument = SeqDocument | GenomeDocument;

/** The tab label of a document. */
export const documentName = (doc: WorkspaceDocument) =>
  doc.kind === 'sequence' ? doc.record.name : doc.file.name;

/**
 * Open documents and the active one. `activeId === null` shows the new-sequence view, which is what
 * the "+" button and an empty workspace display.
 */
export function createDocumentStore() {
  const documents = signal<readonly WorkspaceDocument[]>([]);
  const activeId = signal<string | null>(null);
  let nextId = 1;

  const patch = (id: string, change: Partial<Omit<SeqDocument, 'id' | 'kind'>>) => {
    documents.value = documents.value.map((doc) =>
      doc.id === id && doc.kind === 'sequence' ? { ...doc, ...change } : doc,
    );
  };

  const add = (doc: WorkspaceDocument, at = documents.value.length) => {
    const list = [...documents.value];
    list.splice(at, 0, doc);
    documents.value = list;
    activeId.value = doc.id;
  };

  const activeDocument = computed(() => documents.value.find((doc) => doc.id === activeId.value) ?? null);

  return {
    documents,
    activeId,
    activeDocument,
    /** The open sequences, in tab order: what the analysis views work on. */
    sequences: computed(() => documents.value.filter((doc): doc is SeqDocument => doc.kind === 'sequence')),
    /** The active document when it is a sequence. */
    activeSequence: computed(() => {
      const doc = activeDocument.value;
      return doc?.kind === 'sequence' ? doc : null;
    }),

    /** Adds a document for `record` after the existing tabs and makes it active. Returns its id. */
    open(record: SeqRecord): string {
      const id = `doc-${nextId++}`;
      add({ kind: 'sequence', id, record, activeTab: 'summary' });
      return id;
    },

    /**
     * Adds a genome document at tab position `at` (default: last) and makes it active. Returns its id. Without an
     * index the document shows the first pass in progress.
     */
    openGenome(
      file: FileIdentity,
      handle: FileSystemFileHandle | null,
      index: GenomeIndex | null = null,
      at?: number,
    ): string {
      const id = `doc-${nextId++}`;
      add({ kind: 'genome', id, file, index, handle }, at);
      return id;
    },

    setGenomeIndex(id: string, index: GenomeIndex): void {
      documents.value = documents.value.map((doc) =>
        doc.id === id && doc.kind === 'genome' ? { ...doc, index } : doc,
      );
    },

    /** Closes a document. Closing the active one activates its right neighbour, else its left one. */
    close(id: string): void {
      const list = documents.value;
      const index = list.findIndex((doc) => doc.id === id);
      if (index < 0) return;
      const rest = list.filter((doc) => doc.id !== id);
      documents.value = rest;
      if (activeId.value === id) activeId.value = (rest[index] ?? rest[index - 1])?.id ?? null;
    },

    /** The document with this id, if open. */
    find(id: string): WorkspaceDocument | undefined {
      return documents.peek().find((doc) => doc.id === id);
    },

    activate(id: string): void {
      if (documents.value.some((doc) => doc.id === id)) activeId.value = id;
    },

    /** Shows the new-sequence view without closing any document. */
    showNewSequence(): void {
      activeId.value = null;
    },

    /** Switches a document's tool. A tool that does not apply to the record, such as Digest on a protein, is refused. */
    setActiveTab(id: string, tab: AnalysisTab): void {
      const doc = documents.value.find((d) => d.id === id);
      if (doc?.kind === 'sequence' && !tabAvailable(doc.record, tab)) return;
      patch(id, { activeTab: tab });
    },

    /** Replaces a document's record, e.g. after an annotation edit. */
    setRecord(id: string, record: SeqRecord): void {
      patch(id, { record });
    },
  };
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;

/** The app's document store. */
export const workspace = createDocumentStore();
