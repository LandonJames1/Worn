import { useSyncExternalStore } from 'react';
import type { Backup, BackupItem } from '../../shared/backup';
import { api, download } from './api';
import { put } from './upload';
import { ZipWriter, openZip } from './zip';

// One backup or restore runs at a time, and keeps going if you look at another page.
export type Job = {
  kind: 'backup' | 'restore'; running: boolean; done: number; total: number;
  file?: File; items?: number; photos?: number; result?: { restored: number; here: number; failed: string[]; outfits: number; trips: number; looks: number; missed?: string }; error?: string;
};
let job: Job | null = null;
const watchers = new Set<() => void>();
const show = (next: Job | null) => { job = next; watchers.forEach((f) => f()); };
export const currentJob = () => job;
export const useJob = () => useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, currentJob);
export const clearJob = () => show(null);

async function start(kind: Job['kind'], total: number, work: (step: (extra?: Partial<Job>) => void, stopped: () => boolean) => Promise<Partial<Job>>) {
  if (job?.running) return;
  let mine: Job = { kind, running: true, done: 0, total };
  show(mine);
  const stopped = () => job !== mine;
  const update = (change: Partial<Job>) => { if (!stopped()) show((mine = { ...mine, ...change })); };
  // Ask the phone not to lock its screen, which would pause the work.
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    update({ running: false, ...(await work((extra) => update({ done: mine.done + (extra ? 0 : 1), ...extra }), stopped)) });
  } catch (e) {
    update({ running: false, error: e instanceof Error ? e.message : 'Something went wrong' });
  }
  await awake?.release().catch(() => {});
}

async function twice<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch { return work(); }
}
async function inThrees<T>(list: T[], work: (x: T) => Promise<void>) {
  const todo = [...list];
  await Promise.all([1, 2, 3].map(async () => { for (let x = todo.shift(); x !== undefined; x = todo.shift()) await work(x); }));
}

const PARTS = [
  { name: (id: string) => `photos/${id}.jpg`, link: 'url', cutout: false, put: 'fullUrl' },
  { name: (id: string) => `photos/${id}-shape.png`, link: 'maskUrl', cutout: true, put: 'maskUrl' },
  { name: (id: string) => `small/${id}.jpg`, link: 'thumbUrl', cutout: false, put: 'thumbUrl' },
  { name: (id: string) => `small/${id}-shape.png`, link: 'thumbMaskUrl', cutout: true, put: 'thumbMaskUrl' },
] as const;
type Links = Record<(typeof PARTS)[number]['link'], string | null>;

export const makeBackup = () => start('backup', 0, async (step, stopped) => {
  const closet = await api<Backup>('/export');
  const photos = [...closet.items.flatMap((i) => i.photos), ...(closet.looks ?? []), ...(closet.wears ?? []).flatMap((w) => w.photo ?? [])];
  step({ total: photos.length });
  const zip = new ZipWriter();
  await zip.add('closet.json', new Blob([JSON.stringify(closet, null, 1)]));
  await inThrees(photos, async (p) => {
    if (stopped()) return;
    const files = await twice(async () => {
      const links = await api<Links>(`/photos/${p.id}/url`);
      return Promise.all(PARTS.filter((x) => p.cutout || !x.cutout).map(async (x) => ({ name: x.name(p.id), blob: await download(links[x.link]) })));
    });
    for (const { name, blob } of files) {
      if (!blob?.size) throw new Error('A photo could not be read, so no backup was made. Try again.');
      await zip.add(name, blob);
    }
    step();
  });
  const day = new Date().toLocaleDateString('en-CA');
  return { file: new File([zip.finish()], `Worn backup ${day}.zip`, { type: 'application/zip' }), items: closet.items.length, photos: photos.length };
});

export async function openBackup(file: Blob) {
  const read = await openZip(file);
  const text = await (await read('closet.json'))!.text();
  let closet: Backup;
  try { closet = JSON.parse(text); } catch { throw new Error('This file is not a Worn backup'); }
  if (closet?.app !== 'Worn' || !Array.isArray(closet.items)) throw new Error('This file is not a Worn backup');
  if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(closet.version)) throw new Error('This backup was made by a newer version of the app');
  return { closet, read };
}

// Adds what is missing and leaves everything else alone, so it is safe to run again after a problem.
export const restoreBackup = ({ closet, read }: Awaited<ReturnType<typeof openBackup>>, reload: () => Promise<void>) =>
  start('restore', closet.items.length, async (step, stopped) => {
    const result = { restored: 0, here: 0, failed: [] as string[], outfits: 0, trips: 0, looks: 0, missed: undefined as string | undefined };
    const send = async (links: { id: string } & Record<string, unknown>) => {
      await Promise.all(PARTS.map(async (x) => {
        const url = links[x.put] as string | null;
        if (!url) return;
        const blob = await read(x.name(links.id), x.cutout ? 'image/png' : 'image/jpeg');
        if (!blob) throw new Error('A photo is missing from this backup');
        await put(url, blob);
      }));
    };
    const one = async (item: BackupItem) => {
      const { photos } = await api<{ photos: ({ id: string; done: boolean } & Record<string, string | null>)[] }>('/restore/start', { item });
      if (!photos.length) return false;
      for (const links of photos) await send(links);
      return (await api<{ photos: number }>('/restore/finish', { item })).photos > 0;
    };
    await inThrees(closet.items, async (item) => {
      if (stopped()) return;
      try {
        if (await twice(() => one(item))) result.restored++;
        else result.here++;
      } catch (e) {
        result.failed.push(e instanceof Error ? e.message : 'Something went wrong');
      }
      step();
    });
    // Outfits, trips, what was worn, wishes, disliked outfits, and ideas point at items, so they wait until every item is back.
    if (!result.failed.length && !stopped() && (closet.outfits?.length || closet.trips?.length || closet.wears?.length || closet.wishes?.length || closet.dislikes?.length || closet.ideas?.length)) {
      Object.assign(result, await twice(() => api<{ outfits: number; trips: number }>('/restore/plans', { outfits: closet.outfits, trips: closet.trips, wears: closet.wears, wishes: closet.wishes, dislikes: closet.dislikes, ideas: closet.ideas })));
    }
    // My style only fills blanks, and photos that are already here are left alone.
    if (!stopped()) {
      try {
        if (closet.style) await twice(() => api('/restore/style', closet.style));
        // Photos of what was worn go back to the day they belong to. One that is already there is left alone.
        const more = [
          ...(closet.looks ?? []).map(({ note, groups, createdAt, ...p }) => ({ ...p, to: { look: { note, groups, createdAt } } })),
          ...(closet.wears ?? []).flatMap(({ id: wear, photo }) => (photo ? [{ ...photo, to: { wear } }] : [])),
        ];
        for (const { id, width, height, cutout, to } of more) {
          if (stopped()) break;
          const added = await twice(async () => {
            const links = await api<{ done: boolean }>('/uploads', { id, width, height, cutout });
            if (links.done) return false;
            await send({ ...links, id });
            await api(`/uploads/${id}/complete`, to);
            return true;
          });
          if (added && 'look' in to) result.looks++;
        }
      } catch (e) { result.missed = e instanceof Error ? e.message : 'Something went wrong'; }
    }
    await reload();
    return { result };
  });
