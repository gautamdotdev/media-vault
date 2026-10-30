import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileImage, FileVideo, Play, Star, Grid3X3, List, Search,
  XCircle, RefreshCw
} from 'lucide-react';
import { api } from '@/lib/api';
import { MediaPreview } from './MediaPreview';
import { imageUrl, videoPosterUrl } from './mediaUrls';
import { SharedVaultSkeleton } from './Skeletons';
import type { Vault, MediaItem, FilterOption, ViewMode } from './types';

export function SharedVaultView() {
  const { shareCode } = useParams<{ shareCode: string }>();
  const [vault, setVault] = useState<Vault | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filter, setFilter] = useState<FilterOption>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const fetchSharedVault = async () => {
    if (!shareCode) return;
    setRefreshing(true);
    try {
      const res = await api.getSharedVault(shareCode);
      setVault({ ...res.vault, id: 'shared' });
    } catch (err: any) {
      setError(err.message || 'Shared vault not found');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchSharedVault();
  }, [shareCode]);

  const [refreshing, setRefreshing] = useState(false);

  const filteredMedia = useMemo(() => {
    if (!vault) return [];
    let items = [...vault.media];

    // Filter
    if (filter === 'images') items = items.filter(m => m.type === 'image');
    if (filter === 'videos') items = items.filter(m => m.type === 'video');
    if (filter === 'starred') items = items.filter(m => m.starred);

    // Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      items = items.filter(m => m.name.toLowerCase().includes(q));
    }

    return items;
  }, [vault, filter, searchQuery]);

  if (loading) {
    return (
      <SharedVaultSkeleton />
    );
  }

  if (error || !vault) {
    return (
      <div className="flex flex-col items-center justify-center h-dvh-app bg-vault-bg px-6 text-center">
        <div className="w-16 h-16 bg-vault-elevated flex items-center justify-center mb-6">
          <XCircle size={32} className="text-vault-danger/50" />
        </div>
        <h1 className="text-xl font-bold text-vault-text mb-2">Vault Unreachable</h1>
        <p className="text-sm text-vault-muted max-w-xs">{error || 'This share link might have expired or is incorrect.'}</p>
        <button onClick={() => window.location.href = '/'} className="mt-8 min-h-11 bg-vault-accent px-6 py-2 text-vault-bg text-sm font-bold uppercase tracking-wider">
          Return Home
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-dvh-app bg-vault-bg relative">
      {previewIndex !== null && filteredMedia[previewIndex] && (
        <MediaPreview
          item={filteredMedia[previewIndex]}
          onClose={() => setPreviewIndex(null)}
          onNext={() => setPreviewIndex(previewIndex + 1)}
          onPrev={() => setPreviewIndex(previewIndex - 1)}
          hasNext={previewIndex < filteredMedia.length - 1}
          hasPrev={previewIndex > 0}
          currentIndex={previewIndex}
          totalCount={filteredMedia.length}
        />
      )}

      {/* Header */}
      <div className="flex-shrink-0 border-b border-vault-border">
        <div className="safe-top flex min-h-14 items-center gap-3 px-page">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-vault-text truncate">{vault.name}</p>
            <p className="text-[10px] text-vault-muted uppercase tracking-wider">Shared View (Read-Only)</p>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setSearchOpen(!searchOpen)} aria-label="Search shared media" aria-expanded={searchOpen} className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated">
              <Search size={18} />
            </button>
            <button
              onClick={fetchSharedVault}
              disabled={refreshing}
              title="Sync media"
              aria-label="Sync media"
              className="flex h-11 w-11 items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-40"
            >
              <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
            </button>
            <button onClick={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')} aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'} className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated">
              {viewMode === 'grid' ? <List size={18} /> : <Grid3X3 size={18} />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {searchOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden bg-vault-elevated/30"
            >
              <div className="px-page py-3">
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search shared media..."
                  className="w-full bg-transparent text-sm text-vault-text placeholder:text-vault-muted focus:outline-none"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center gap-6 overflow-x-auto px-page no-scrollbar">
          {(['all', 'images', 'videos', 'starred'] as FilterOption[]).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`relative min-h-11 text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-colors ${filter === f ? 'text-vault-accent' : 'text-vault-muted hover:text-vault-text'
                }`}
            >
              {f}
              {filter === f && (
                <motion.div layoutId="shared-active-tab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-vault-accent" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-page py-4 no-scrollbar">
        {filteredMedia.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-vault-muted opacity-30 gap-3">
            <FileImage size={40} strokeWidth={1} />
            <p className="text-xs uppercase tracking-widest">No shared media</p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-3 gap-2 md:grid-cols-4 lg:grid-cols-6">
            {filteredMedia.map((m, idx) => (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                aria-label={`Open ${m.name}`}
                onClick={() => setPreviewIndex(idx)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setPreviewIndex(idx);
                  }
                }}
                className="aspect-square bg-vault-elevated group cursor-pointer overflow-hidden relative border border-vault-border hover:border-vault-muted transition-colors"
              >
                {m.type === 'video' ? (
                  <div className="w-full h-full flex items-center justify-center">
                    <SharedVideoThumb media={m} />
                    <div className="absolute top-2 right-2 p-1 bg-black/40 rounded-full">
                      <Play size={10} className="text-white fill-white" />
                    </div>
                  </div>
                ) : (
                  <SharedVaultImage media={m} />
                )}
                <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity" />
                {m.starred && <Star size={10} className="absolute top-2 left-2 text-vault-accent fill-vault-accent" />}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredMedia.map((m, idx) => (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                aria-label={`Open ${m.name}`}
                onClick={() => setPreviewIndex(idx)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setPreviewIndex(idx);
                  }
                }}
                className="flex min-h-14 items-center gap-3 border border-vault-border bg-vault-elevated/50 p-2 hover:border-vault-muted cursor-pointer transition-colors"
              >
                <div className="w-12 h-12 flex-shrink-0 bg-vault-elevated flex items-center justify-center">
                  {m.type === 'image' ? <SharedVaultImage media={m} /> : <Play size={16} className="text-vault-muted" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-vault-text truncate">{m.name}</p>
                  <p className="text-[10px] text-vault-muted mt-0.5">{m.size} • {m.date}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Re-implement simplified versions of VaultImage and VideoThumb for SharedView
// to avoid heavy dependencies or complexity in the shared page

function SharedVaultImage({ media }: { media: MediaItem }) {
  if (!media.url) return <div className="w-full h-full bg-vault-elevated animate-pulse" />;
  return (
    <img
      src={imageUrl(media.url, media.name, { width: 640, height: 640, crop: 'fill' })}
      alt={media.name}
      className="w-full h-full object-cover"
      width={640}
      height={640}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

function SharedVideoThumb({ media }: { media: MediaItem }) {
  const poster = media.url ? videoPosterUrl(media.url, 640) : null;
  if (!poster) {
    return <div className="w-full h-full flex items-center justify-center"><FileVideo size={24} className="text-vault-muted" /></div>;
  }
  return (
    <img
      src={poster}
      alt={media.name}
      className="w-full h-full object-cover"
      width={640}
      height={640}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={(event) => { (event.target as HTMLImageElement).style.display = 'none'; }}
    />
  );
}
