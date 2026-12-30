import type { Details } from './lists';
import type { Plans } from './plans';
import type { Style } from './style';

// What a backup file says about the closet. Photo files sit next to it, named after each photo's id.
export type BackupPhoto = {
  id: string; kind: 'garment' | 'label' | 'open'; width: number | null; height: number | null;
  cutout: boolean; replaces: string | null; createdAt: string;
};
export type BackupItem = Details & { id: string; mainPhotoId: string; createdAt: string; archivedAt: string | null; photos: BackupPhoto[] };
// A photo of an outfit the owner likes.
export type BackupLook = Pick<BackupPhoto, 'id' | 'width' | 'height' | 'cutout' | 'createdAt'> & { note: string | null; groups?: string[] };
// Version 1 was made before outfits and trips existed, and version 2 before fit and sleeves, and version 3 before My style, and version 4 before groups, and version 5 before open photos, and version 6 before what was worn and the wish list.
export type Backup = { app: 'Worn'; version: 1 | 2 | 3 | 4 | 5 | 6 | 7; savedAt: string; items: BackupItem[]; style?: Style; looks?: BackupLook[] } & Partial<Plans>;
