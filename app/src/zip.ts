// Reads and writes plain .zip files, so a backup opens on any computer without this app.
// Photos are already compressed, so files are stored as they are.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function checksum(data: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// Beyond this, a zip needs a newer format that this file does not write.
const MAX_BYTES = 3.9e9;
const MAX_FILES = 65_000;

export class ZipWriter {
  private parts: BlobPart[] = [];
  private index: Uint8Array<ArrayBuffer>[] = [];
  private at = 0;
  private files = 0;

  async add(name: string, file: Blob) {
    const crc = checksum(new Uint8Array(await file.arrayBuffer()));
    const path = new TextEncoder().encode(name);
    const start = this.at;
    if (start + file.size > MAX_BYTES || this.files >= MAX_FILES) throw new Error('Your closet is too large for one backup file');
    const head = (central: boolean) => {
      const size = central ? 46 : 30;
      const bytes = new Uint8Array(size + path.length);
      const v = new DataView(bytes.buffer);
      let o = 0;
      const u16 = (...all: number[]) => { for (const n of all) { v.setUint16(o, n, true); o += 2; } };
      const u32 = (...all: number[]) => { for (const n of all) { v.setUint32(o, n, true); o += 4; } };
      u32(central ? 0x02014b50 : 0x04034b50);
      if (central) u16(20);
      u16(20, 0x0800, 0, 0, 0x21); // version, names are UTF-8, stored, no time, 1 January 1980
      u32(crc, file.size, file.size);
      u16(path.length, 0);
      if (central) { u16(0, 0, 0); u32(0, start); }
      bytes.set(path, size);
      return bytes;
    };
    const local = head(false);
    this.parts.push(local, file);
    this.index.push(head(true));
    this.at += local.length + file.size;
    this.files++;
  }

  finish() {
    const size = this.index.reduce((n, x) => n + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.files, true);
    end.setUint16(10, this.files, true);
    end.setUint32(12, size, true);
    end.setUint32(16, this.at, true);
    return new Blob([...this.parts, ...this.index, end.buffer], { type: 'application/zip' });
  }
}

const bad = () => new Error('This file is not a complete backup');
const view = async (b: Blob) => new DataView(await b.arrayBuffer());

// Gives a function that reads one file by name, or null if it is not in the zip.
export async function openZip(zip: Blob) {
  const tail = await view(zip.slice(Math.max(0, zip.size - 65_557)));
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const start = tail.getUint32(e + 16, true);
  const index = await view(zip.slice(start, start + tail.getUint32(e + 12, true)));
  const files = new Map<string, { method: number; crc: number; packed: number; at: number }>();
  for (let o = 0; o + 46 <= index.byteLength && index.getUint32(o, true) === 0x02014b50;) {
    const length = index.getUint16(o + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(index.buffer, o + 46, length));
    files.set(name, { method: index.getUint16(o + 10, true), crc: index.getUint32(o + 16, true), packed: index.getUint32(o + 20, true), at: index.getUint32(o + 42, true) });
    o += 46 + length + index.getUint16(o + 30, true) + index.getUint16(o + 32, true);
  }
  // A Mac may unzip a download by itself. Zipping that folder again adds the folder's name and compresses the files.
  const list = [...files.keys()].filter((n) => !n.startsWith('__MACOSX/') && n.endsWith('closet.json'));
  if (list.length !== 1) throw bad();
  const folder = list[0].slice(0, -'closet.json'.length);
  return async (name: string, type = ''): Promise<Blob | null> => {
    const f = files.get(folder + name);
    if (!f) return null;
    const head = await view(zip.slice(f.at, f.at + 30));
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw bad();
    const from = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = zip.slice(from, from + f.packed);
    if (f.method !== 0 && f.method !== 8) throw bad();
    const data = await (f.method ? new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : raw).arrayBuffer();
    if (checksum(new Uint8Array(data)) !== f.crc) throw new Error('Part of this backup is damaged');
    return new Blob([data], { type });
  };
}
