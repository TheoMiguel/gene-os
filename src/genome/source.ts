import { ByteSource, inflate, isGzip } from './gzip';
import type { Compression } from './types';

/** Bytes per read from the file. The whole pipeline holds a few of these at a time. */
export const READ_CHUNK_BYTES = 2 * 1024 * 1024;

/** The file's bytes from `from`, in chunks, read slice by slice so the file is never in memory whole. */
export async function* fileChunks(
  file: Blob,
  from = 0,
  to = file.size,
  onRead?: (end: number) => void,
): AsyncGenerator<Uint8Array> {
  for (let at = from; at < to; ) {
    const end = Math.min(to, at + READ_CHUNK_BYTES);
    const chunk = new Uint8Array(await file.slice(at, end).arrayBuffer());
    if (chunk.length === 0) return;
    at += chunk.length;
    onRead?.(at);
    yield chunk;
  }
}

/** First bytes of the file name a gzip stream. */
export async function compressionOf(file: Blob): Promise<Compression> {
  return isGzip(new Uint8Array(await file.slice(0, 2).arrayBuffer())) ? 'gzip' : 'none';
}

/**
 * The FASTA text of a file as chunks, inflated when it is gzip. `onRead` reports how many bytes of the file itself
 * were read, which is the progress of the pass.
 */
export function textChunks(
  file: Blob,
  compression: Compression,
  onRead?: (end: number) => void,
): AsyncIterable<Uint8Array> {
  const raw = fileChunks(file, 0, file.size, onRead);
  return compression === 'gzip' ? inflate(new ByteSource(raw)) : raw;
}

/** What a file holds, from its first bytes. */
export type ContentKind = 'fasta' | 'fastq' | 'other';

/**
 * Classifies the start of a text: FASTA opens with `>`, FASTQ with `@` and has a `+` line third. Leading blank
 * lines are skipped.
 */
export function contentKind(head: Uint8Array): ContentKind {
  const text = new TextDecoder('latin1').decode(head);
  const lines = text.replace(/^\s+/, '').split(/\r?\n/);
  const first = lines[0] ?? '';
  if (first.startsWith('>')) return 'fasta';
  if (first.startsWith('@') && (lines.length < 3 || (lines[2] ?? '').startsWith('+'))) return 'fastq';
  return 'other';
}

/** Bytes inspected to classify a file. */
const SNIFF_BYTES = 64 * 1024;

/** The first bytes of the text a file holds, inflated when it is gzip. */
export async function headOf(file: Blob, compression: Compression, limit = SNIFF_BYTES): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of textChunks(compression === 'gzip' ? file : file.slice(0, limit), compression)) {
    parts.push(chunk);
    length += chunk.length;
    if (length >= limit) break;
  }
  const out = new Uint8Array(Math.min(length, limit));
  let at = 0;
  for (const part of parts) {
    out.set(part.subarray(0, out.length - at), at);
    at += Math.min(part.length, out.length - at);
    if (at >= out.length) break;
  }
  return out;
}

/** The whole text of a file when it inflates to at most `limit` bytes, else null. */
export async function readTextUpTo(
  file: Blob,
  compression: Compression,
  limit: number,
): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of textChunks(file, compression)) {
    length += chunk.length;
    if (length > limit) return null;
    parts.push(compression === 'gzip' ? chunk : chunk.slice());
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
