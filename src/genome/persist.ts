import { totalsOf } from './indexer';
import type { Compression, FileIdentity, GenomeIndex, GenomeSequence } from './types';

/** What the session stores for a genome document: the index and how to find the file again, never its bytes. */
export interface StoredGenome {
  readonly file: FileIdentity;
  readonly index: GenomeIndex;
  readonly handle: FileSystemFileHandle | null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function parseSequence(value: unknown): GenomeSequence | null {
  if (!isObject(value)) return null;
  const { name, description, gcBins, regular } = value;
  const counts = ['length', 'gc', 'n', 'softMasked', 'offset', 'lineBases', 'lineBytes'] as const;
  if (typeof name !== 'string' || typeof description !== 'string' || typeof regular !== 'boolean')
    return null;
  // A tag check, not instanceof: a stored array may come from another realm.
  const bins = Object.prototype.toString.call(gcBins) === '[object Uint8Array]';
  if (!bins || !counts.every((key) => isCount(value[key]))) return null;
  return value as unknown as GenomeSequence;
}

/** Reads a stored genome entry. Anything damaged gives null, and the session skips that document. */
export function parseStoredGenome(value: unknown): StoredGenome | null {
  if (!isObject(value) || !isObject(value.file) || !isObject(value.index)) return null;
  const { name, size, lastModified } = value.file;
  if (typeof name !== 'string' || !isCount(size) || typeof lastModified !== 'number') return null;
  const { sequences, compression, uncompressedBytes } = value.index;
  if (!Array.isArray(sequences) || !isCount(uncompressedBytes)) return null;
  if (compression !== 'none' && compression !== 'gzip') return null;
  const parsed = sequences.map(parseSequence);
  if (parsed.some((entry) => entry === null)) return null;
  const valid = parsed as GenomeSequence[];
  const handle =
    typeof FileSystemFileHandle !== 'undefined' && value.handle instanceof FileSystemFileHandle
      ? value.handle
      : null;
  return {
    file: { name, size, lastModified },
    index: {
      sequences: valid,
      totals: totalsOf(valid),
      compression: compression as Compression,
      uncompressedBytes,
    },
    handle,
  };
}

/** A file the user picked again belongs to a stored genome when its name and size match. */
export const sameFile = (file: Pick<File, 'name' | 'size'>, identity: FileIdentity) =>
  file.name === identity.name && file.size === identity.size;

export const identityOf = (file: File): FileIdentity => ({
  name: file.name,
  size: file.size,
  lastModified: file.lastModified,
});
