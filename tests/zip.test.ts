import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { ZipWriter, openZip } from '../app/src/zip';

const photo = crypto.getRandomValues(new Uint8Array(50_000));
async function make() {
  const zip = new ZipWriter();
  await zip.add('closet.json', new Blob(['{"name":"Café"}'.repeat(200)]));
  await zip.add('photos/a.jpg', new Blob([photo]));
  return new Uint8Array(await zip.finish().arrayBuffer());
}
const bytes = async (b: Blob | null) => Buffer.from(await b!.arrayBuffer());

test('a backup opens with ordinary tools, and still works after being unzipped and zipped again', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'worn-zip-'));
  try {
    writeFileSync(join(dir, 'b.zip'), await make());
    execFileSync('unzip', ['-tq', 'b.zip'], { cwd: dir });
    execFileSync('unzip', ['-q', 'b.zip', '-d', 'Worn backup'], { cwd: dir });
    expect(readFileSync(join(dir, 'Worn backup/photos/a.jpg'))).toEqual(Buffer.from(photo));
    execFileSync('zip', ['-qr', 'again.zip', 'Worn backup'], { cwd: dir });
    const read = await openZip(new Blob([readFileSync(join(dir, 'again.zip'))]));
    expect(await bytes(await read('photos/a.jpg'))).toEqual(Buffer.from(photo));
    expect((await bytes(await read('closet.json'))).toString()).toContain('Café');
    expect(await read('photos/b.jpg')).toBeNull();
  } finally { rmSync(dir, { recursive: true }); }
});

test('damaged and unrelated files are refused', async () => {
  const good = await make();
  await expect(openZip(new Blob([good.slice(0, 40_000)]))).rejects.toThrow('not a complete backup');
  await expect(openZip(new Blob(['hello']))).rejects.toThrow('not a complete backup');
  const damaged = good.slice();
  damaged[20_000] ^= 1;
  await expect((await openZip(new Blob([damaged])))('photos/a.jpg')).rejects.toThrow('damaged');
});
