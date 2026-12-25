import { inflateSync } from 'fflate';

// Minimal random-access ZIP reader. With HTTP Range requests it reads only the central
// directory and the few entries we need (OPF + cover), so metadata for a large library
// is extracted without downloading every book in full.

export interface ByteSource {
  size: number;
  read(start: number, length: number): Promise<Uint8Array>;
}

export function blobSource(blob: Blob): ByteSource {
  return {
    size: blob.size,
    read: async (start, length) => new Uint8Array(await blob.slice(start, start + length).arrayBuffer()),
  };
}

export async function httpSource(url: string, knownSize: number, signal?: AbortSignal): Promise<ByteSource> {
  let full: Uint8Array | null = null;
  const loadAll = async () => {
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    full = new Uint8Array(await r.arrayBuffer());
    return full;
  };
  // Small books: a single plain request is cheaper than several ranged ones.
  if (!knownSize || knownSize < 700_000) {
    const all = await loadAll();
    return { size: all.length, read: async (s, l) => all.subarray(s, s + l) };
  }
  return {
    size: knownSize,
    async read(start, length) {
      if (full) return full.subarray(start, start + length);
      const r = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` }, signal });
      if (r.status === 206) return new Uint8Array(await r.arrayBuffer());
      if (r.status === 200) {
        // Server ignored the Range header: keep the whole body and serve from memory.
        full = new Uint8Array(await r.arrayBuffer());
        return full.subarray(start, start + length);
      }
      throw new Error(`HTTP ${r.status}`);
    },
  };
}

export interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  size: number;
  offset: number;
}

export class Zip {
  private byName = new Map<string, ZipEntry>();
  private byLower = new Map<string, ZipEntry>();
  private constructor(private src: ByteSource, public entries: ZipEntry[]) {
    for (const e of entries) {
      this.byName.set(e.name, e);
      this.byLower.set(e.name.toLowerCase(), e);
    }
  }

  static async open(src: ByteSource): Promise<Zip> {
    const tailLen = Math.min(src.size, 65536 + 22);
    const tailStart = src.size - tailLen;
    const tail = await src.read(tailStart, tailLen);
    const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('Ne ZIP/EPUB failas');
    const count = dv.getUint16(eocd + 10, true);
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    if (cdOffset === 0xffffffff) throw new Error('ZIP64 nepalaikomas');
    const cd = cdOffset >= tailStart ? tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize) : await src.read(cdOffset, cdSize);
    const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const dec = new TextDecoder();
    const entries: ZipEntry[] = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cv.getUint32(p, true) !== 0x02014b50) break;
      const nameLen = cv.getUint16(p + 28, true);
      const extraLen = cv.getUint16(p + 30, true);
      const commentLen = cv.getUint16(p + 32, true);
      entries.push({
        name: dec.decode(cd.subarray(p + 46, p + 46 + nameLen)),
        method: cv.getUint16(p + 10, true),
        compSize: cv.getUint32(p + 20, true),
        size: cv.getUint32(p + 24, true),
        offset: cv.getUint32(p + 42, true),
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return new Zip(src, entries);
  }

  find(name: string): ZipEntry | undefined {
    return this.byName.get(name) || this.byLower.get(name.toLowerCase());
  }

  async read(entry: ZipEntry): Promise<Uint8Array> {
    const guess = 30 + entry.name.length * 3 + 128;
    let buf = await this.src.read(entry.offset, Math.min(guess + entry.compSize, this.src.size - entry.offset));
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (dv.getUint32(0, true) !== 0x04034b50) throw new Error('Sugadintas ZIP įrašas');
    const dataStart = 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
    if (dataStart + entry.compSize > buf.length) buf = await this.src.read(entry.offset, dataStart + entry.compSize);
    const data = buf.subarray(dataStart, dataStart + entry.compSize);
    if (entry.method === 0) return data;
    if (entry.method === 8) return inflateSync(data, { out: new Uint8Array(entry.size) });
    throw new Error(`Nepalaikomas glaudinimo metodas ${entry.method}`);
  }

  async text(entry: ZipEntry): Promise<string> {
    return new TextDecoder().decode(await this.read(entry));
  }
}
