export type ViewState = 'home' | 'create' | 'access' | 'vault-open';

export interface MediaItem {
  id: string;
  type: 'image' | 'video';
  name: string;
  size: string;
  date: string;
  starred: boolean;
  url: string | null;
  duration?: string;
  cloudinaryPublicId?: string | null;
  folderId?: string | null;
  sizeBytes?: number | null;
  format?: string | null;
  resourceType?: string | null;
  width?: number | null;
  height?: number | null;
  trashedAt?: string | null;
  trashExpiresAt?: string | null;
  trashPreviousFolderId?: string | null;
}

export interface VaultFolder {
  folderId: string;
  name: string;
  parentFolderId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export function getFolderPath(folder: VaultFolder, folders: VaultFolder[]): string {
  const foldersById = new Map(folders.map((entry) => [entry.folderId, entry]));
  const segments = [folder.name];
  let parent = folder.parentFolderId ? foldersById.get(folder.parentFolderId) : undefined;
  while (parent) {
    segments.unshift(parent.name);
    parent = parent.parentFolderId ? foldersById.get(parent.parentFolderId) : undefined;
  }
  return segments.join(" / ");
}

export function getFolderDescendantIds(folderId: string, folders: VaultFolder[]): Set<string> {
  const descendants = new Set([folderId]);
  let foundNewDescendant = true;
  while (foundNewDescendant) {
    foundNewDescendant = false;
    for (const folder of folders) {
      if (
        folder.parentFolderId &&
        descendants.has(folder.parentFolderId) &&
        !descendants.has(folder.folderId)
      ) {
        descendants.add(folder.folderId);
        foundNewDescendant = true;
      }
    }
  }
  return descendants;
}

export interface VaultSecurity {
  biometricRequired: boolean;
  hasRecoveryCodes: boolean;
}

export interface Vault {
  id: string;
  name: string;
  description?: string;
  media: MediaItem[];
  folders?: VaultFolder[];
  trashCount?: number;
  recoveryEmail?: string | null;
  scheduledDestroyAt?: string | null;
  themeColor: string;
  shareCode?: string;
  shareEnabled?: boolean;
  shareConfig?: {
    type: 'full' | 'selected';
    sharedIds: string[];
  };
  status?: 'active' | 'pending';
  isAdmin?: boolean;
  pendingExpiresAt?: string | null;
  security?: VaultSecurity;
}

export type VaultMap = Record<string, Vault>;

export type SortOption = 'newest' | 'oldest' | 'name' | 'size';
export type FilterOption = 'all' | 'images' | 'videos' | 'starred' | 'recent';
export type ViewMode = 'grid' | 'list';

/** Which share mutation is in flight, so each control can show its own spinner. */
export type ShareAction = 'enable' | 'disable' | 'save' | null;
