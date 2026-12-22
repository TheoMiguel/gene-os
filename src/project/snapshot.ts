import { batch, signal } from '@preact/signals';
import type { SeqRecord } from '../engine/types';
import { type DocumentStore, type SeqDocument, workspace } from '../state/documents';
import { viewOf } from '../state/view';
import { readSections, resolveSections, writeSections } from './sections';
import {
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type ProjectData,
  type ProjectDocument,
  type ViewConfig,
} from './types';

/** The project name the user typed. It names the file and heads the comparison report. */
export const projectName = signal('');

/**
 * The record as it is saved: automatically detected features are left out, because they are recomputed from the
 * sequence and never belong to the user's data. Returns the same object when there is nothing to leave out.
 */
export function persistableRecord(record: SeqRecord): SeqRecord {
  return record.features.some((feature) => feature.origin === 'detected')
    ? { ...record, features: record.features.filter((feature) => feature.origin !== 'detected') }
    : record;
}

/** Reads a document's view configuration. Reading signals here makes an enclosing effect track them. */
export function captureView(docId: string): ViewConfig {
  const view = viewOf(docId);
  return {
    selection: view.selection.value,
    caret: view.caret.value,
    search: view.search.value,
    overlays: view.overlays.value,
    lineLength: view.lineLength.value,
    frames: view.frames.value,
  };
}

/** The user-facing state of one document, without its record. */
export function captureDocumentState(
  doc: SeqDocument,
  store: DocumentStore = workspace,
): Omit<ProjectDocument, 'record'> {
  const group = store.groups.value.find((one) => one.id === doc.groupId);
  return {
    activeTab: doc.activeTab,
    group: group?.name ?? null,
    view: captureView(doc.id),
    sections: readSections(doc.id),
  };
}

/** Reads the whole workspace into project data. */
export function captureProject(store: DocumentStore = workspace, name = projectName.value): ProjectData {
  const docs = store.sequences.value;
  const activeId = store.activeId.value;
  const index = docs.findIndex((doc) => doc.id === activeId);
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    app: 'GENE_OS',
    name,
    savedAt: new Date().toISOString(),
    activeIndex: index >= 0 ? index : null,
    documents: docs.map((doc) => ({
      record: persistableRecord(doc.record),
      ...captureDocumentState(doc, store),
    })),
  };
}

/** Puts a stored view configuration on a document's view state. */
export function applyView(docId: string, config: ViewConfig): void {
  const view = viewOf(docId);
  batch(() => {
    if (config.selection) view.select(config.selection.start, config.selection.end, config.selection.strand);
    else view.moveCaret(config.caret);
    view.search.value = config.search;
    view.overlays.value = config.overlays;
    view.lineLength.value = config.lineLength;
    view.frames.value = config.frames;
  });
  if (config.selection) view.caret.value = config.caret;
}

/** Opens one stored document in the workspace and restores its tab, view and sections. Returns its new id. */
export function openProjectDocument(doc: ProjectDocument, store: DocumentStore = workspace): string {
  const id = store.open(doc.record);
  store.setActiveTab(id, doc.activeTab);
  applyView(id, doc.view);
  writeSections(id, doc.sections);
  return id;
}

/**
 * Puts the documents of a project back in their groups. Groups are stored by name on each document, so a run of
 * neighbours that carry the same name becomes one group again: ids are new on every restore, names are not.
 */
function restoreGroups(data: ProjectData, ids: readonly string[], store: DocumentStore): void {
  let run: { readonly name: string; readonly id: string; groupId: string | null } | null = null;
  data.documents.forEach((doc, index) => {
    const id = ids[index];
    if (doc.group === null || id === undefined) {
      run = null;
      return;
    }
    if (run?.name !== doc.group) {
      run = { name: doc.group, id, groupId: null };
      return;
    }
    const groupId = store.group(id, run.id);
    if (groupId !== null && run.groupId === null) {
      store.renameGroup(groupId, run.name);
      run.groupId = groupId;
    }
  });
}

/**
 * Adds every document of a project to the workspace, after the documents that are open, then activates the one
 * that was active when the project was saved. An empty project shows the new-sequence view. Returns the new ids.
 */
export function applyProject(data: ProjectData, store: DocumentStore = workspace): string[] {
  const ids = data.documents.map((doc) => openProjectDocument(doc, store));
  restoreGroups(data, ids, store);
  resolveSections(ids);
  const active = data.activeIndex === null ? undefined : ids[data.activeIndex];
  if (active) store.activate(active);
  else if (ids.length === 0) store.showNewSequence();
  if (data.name !== '') projectName.value = data.name;
  return ids;
}
