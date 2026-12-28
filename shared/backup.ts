import type { Details } from './lists';

// What a backup file says about the closet. Photo files sit next to it, named after each photo's id.
export type BackupPhoto = {
  id: string; kind: 'garment' | 'label'; width: number | null; height: number | null;
  cutout: boolean; replaces: string | null; createdAt: string;
};
export type BackupItem = Details & { id: string; mainPhotoId: string; createdAt: string; archivedAt: string | null; photos: BackupPhoto[] };
export type Backup = { app: 'Worn'; version: 1; savedAt: string; items: BackupItem[] };
