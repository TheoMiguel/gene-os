import { GenomeError } from './types';

/** Reads chunks from an async source, with room to give bytes back. */
export class ByteSource {
  private readonly iterator: AsyncIterator<Uint8Array>;
  private readonly returned: Uint8Array[] = [];
  /** True once the source has no more chunks. */
  ended = false;

  constructor(source: AsyncIterable<Uint8Array>) {
    this.iterator = source[Symbol.asyncIterator]();
  }

  async next(): Promise<Uint8Array | null> {
    const back = this.returned.pop();
    if (back) return back;
    if (this.ended) return null;
    const step = await this.iterator.next();
    if (step.done) {
      this.ended = true;
      return null;
    }
    return step.value;
  }

  /** Puts bytes back; the next `next` returns them first. */
  unread(bytes: Uint8Array): void {
    if (bytes.length > 0) this.returned.push(bytes);
  }

  /** At least `count` bytes, or fewer at the end of the source. The bytes stay unread. */
  async peek(count: number): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    let length = 0;
    while (length < count) {
      const chunk = await this.next();
      if (!chunk) break;
      parts.push(chunk);
      length += chunk.length;
    }
    const joined = concat(parts, length);
    this.unread(joined);
    return joined;
  }

  /** Exactly `count` bytes, or fewer at the end of the source. */
  async take(count: number): Promise<Uint8Array> {
    const bytes = await this.peek(count);
    this.returned.pop();
    this.unread(bytes.subarray(count));
    return bytes.subarray(0, count);
  }
}

export function concat(parts: readonly Uint8Array[], length = parts.reduce((s, p) => s + p.length, 0)) {
  if (parts.length === 1) return parts[0] as Uint8Array;
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const isGzip = (head: Uint8Array) => head[0] === 0x1f && head[1] === 0x8b;

const FEXTRA = 4;

/**
 * The size of a BGZF block from its header (the `BC` extra subfield), or null when the member is plain gzip.
 * bgzip writes a file as many small gzip members that each say how long they are.
 */
export function bgzfBlockSize(head: Uint8Array): number | null {
  if (head.length < 18 || !isGzip(head) || ((head[3] as number) & FEXTRA) === 0) return null;
  const extraLength = (head[10] as number) | ((head[11] as number) << 8);
  let at = 12;
  const end = Math.min(12 + extraLength, head.length);
  while (at + 4 <= end) {
    const length = (head[at + 2] as number) | ((head[at + 3] as number) << 8);
    if (head[at] === 66 && head[at + 1] === 67 && length === 2 && at + 6 <= end)
      return ((head[at + 4] as number) | ((head[at + 5] as number) << 8)) + 1;
    at += 4 + length;
  }
  return null;
}

/** Compressed bytes the decompressor may still hold when it reports the end of a member. */
const RECENT_BYTES = 16 * 1024 * 1024;

async function* inflateBlock(block: Uint8Array): AsyncGenerator<Uint8Array> {
  const stream = new Blob([block as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } catch {
    throw new GenomeError('badGzip');
  }
}

/** Where the next member starts after a member that inflated to `size` bytes: its ISIZE field, then a magic. */
function nextMemberStart(bytes: Uint8Array, size: number): number {
  const isize = size >>> 0;
  for (let p = 4; p + 7 <= bytes.length; p++) {
    if (bytes[p + 4] !== 0x1f || bytes[p + 5] !== 0x8b || bytes[p + 6] !== 8) continue;
    const field =
      ((bytes[p] as number) | ((bytes[p + 1] as number) << 8) | ((bytes[p + 2] as number) << 16)) +
      (bytes[p + 3] as number) * 0x1000000;
    if (field === isize) return p + 4;
  }
  return -1;
}

/**
 * Inflates one gzip member of unknown length. The browser's decompressor stops with an error when bytes follow
 * the member; the next member then starts after the 8-byte trailer, whose ISIZE matches the bytes inflated.
 */
async function* inflateMember(source: ByteSource): AsyncGenerator<Uint8Array> {
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const recent: Uint8Array[] = [];
  let recentBytes = 0;
  let sourceEnded = false;
  const pump = (async () => {
    try {
      for (;;) {
        const chunk = await source.next();
        if (!chunk) {
          sourceEnded = true;
          await writer.close();
          return;
        }
        recent.push(chunk);
        recentBytes += chunk.length;
        while (recent.length > 2 && recentBytes - (recent[0] as Uint8Array).length >= RECENT_BYTES)
          recentBytes -= (recent.shift() as Uint8Array).length;
        await writer.write(chunk as Uint8Array<ArrayBuffer>);
      }
    } catch {
      // The decompressor stopped; the reading side reports why.
    }
  })();

  let inflated = 0;
  let settled = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        settled = true;
        await pump;
        return;
      }
      inflated += value.length;
      yield value;
    }
  } catch {
    settled = true;
    await pump;
    const held = concat(recent, recentBytes);
    const start = nextMemberStart(held, inflated);
    if (start >= 0) {
      source.unread(held.subarray(start));
      return;
    }
    // Padding after the last member (some tools write zeros) ends the stream; anything else is damage.
    if (sourceEnded && inflated > 0) return;
    throw new GenomeError('badGzip');
  } finally {
    // The caller stopped early (a region was complete): stop pulling the file.
    if (!settled) void reader.cancel().catch(() => {});
  }
}

/**
 * Inflates a gzip stream of one member or many (concatenated files, BGZF). BGZF blocks are cut by their stated
 * size; other members are inflated until the decompressor reaches their end.
 */
export async function* inflate(source: ByteSource): AsyncGenerator<Uint8Array> {
  for (;;) {
    const head = await source.peek(18);
    if (head.length === 0) return;
    if (!isGzip(head)) {
      if (head.every((b) => b === 0)) return;
      throw new GenomeError('badGzip');
    }
    const block = bgzfBlockSize(head);
    if (block === null) yield* inflateMember(source);
    else {
      const bytes = await source.take(block);
      if (bytes.length < block) throw new GenomeError('badGzip');
      yield* inflateBlock(bytes);
    }
  }
}
