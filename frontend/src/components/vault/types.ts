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
  themeColor: string;
  shareCode?: string;
  shareEnabled?: boolean;
  shareConfig?: {
    type: 'full' | 'selected';
    sharedIds: string[];
  };
  status?: 'active' | 'pending';
  pendingExpiresAt?: string | null;
  security?: VaultSecurity;
}

export type VaultMap = Record<string, Vault>;

export type SortOption = 'newest' | 'oldest' | 'name' | 'size';
export type FilterOption = 'all' | 'images' | 'videos' | 'starred' | 'recent';
export type ViewMode = 'grid' | 'list';

/** Which share mutation is in flight, so each control can show its own spinner. */
export type ShareAction = 'enable' | 'disable' | 'save' | null;
