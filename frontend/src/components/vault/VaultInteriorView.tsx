import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, FolderPlus, Share2, SlidersHorizontal, Upload } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api } from '@/lib/api';
import { useToast } from './Toast';
import { MediaPreview } from './MediaPreview';
import { DangerConfirmDialog } from './DangerConfirmDialog';
import { UploadView } from './UploadView';
import { UploadViewV2 } from './UploadViewV2';
import { ArchiveView } from './ArchiveView';
import { TrashView } from './TrashView';
import { VaultSettingsView } from './VaultSettingsView';
import { VaultLogsView } from './VaultLogsView';
import { ShareDrawer } from './ShareDrawer';
import { VaultToolbar } from './VaultToolbar';
import { MediaGrid } from './MediaGrid';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { isImageMedia, isVideoMedia } from './mediaType';
import { SelectionBar } from './SelectionBar';
import { useVaultStore } from '@/stores/useVaultStore';
import { useVaultActions } from '@/hooks/useVaultActions';
import { useIsMobile } from '@/hooks/use-mobile';
import { uploadV2Enabled } from '@/lib/upload/uploadConfig';
import type { Vault, FilterOption, SortOption, ViewMode, ShareAction } from './types';
import { adminApi, AdminApiError } from '../../admin/adminApi';
import { setAdminSession } from '../../admin/adminSession';





const EMPTY_SELECTION: string[] = [];

export function VaultInteriorView({ vaultId }: { vaultId: string }) {
  const vault = useVaultStore((state) => state.vaults[vaultId]);
  if (!vault) return null;
  return <VaultInteriorContent vaultId={vaultId} vault={vault} />;
}

function VaultInteriorContent({
  vaultId,
  vault,
}: {
  vaultId: string;
  vault: Vault;
}) {
  const theme = useVaultStore((state) => state.theme);
  const setTheme = useVaultStore((state) => state.setTheme);
  const isMobile = useIsMobile();
  const {
    lock: onLock,
    revokeAccess: onRevokeAccess,
    refresh: onRefresh,
    updateVault: onUpdateVault,
    deleteVault: onDeleteVault,
    clearAllMedia: onClearAllMedia,
    removeMedia: onRemoveMedia,
    toggleStar: onToggleStar,
    uploadMedia: onUploadMedia,
    moveMediaToFolder,
    createFolder,
  } = useVaultActions(vaultId);

  const selection = useVaultStore((state) => state.selection[vaultId] ?? EMPTY_SELECTION);
  const setSelection = useVaultStore((state) => state.setSelection);
  const shareDraft = useVaultStore((state) => state.shareDrafts[vaultId]);
  const setShareDraft = useVaultStore((state) => state.setShareDraft);
  const clearShareDraft = useVaultStore((state) => state.clearShareDraft);

  const selected = useMemo(() => new Set(selection), [selection]);
  const setSelected = useCallback(
    (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => {
      const prev = new Set(useVaultStore.getState().selection[vaultId] ?? EMPTY_SELECTION);
      const next = typeof updater === 'function' ? updater(prev) : updater;
      setSelection(vaultId, Array.from(next));
    },
    [setSelection, vaultId],
  );

  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await onRefresh(); } catch { /* silent */ }
    finally { setRefreshing(false); }
  }, [onRefresh]);

  const [filter, setFilter] = useState<FilterOption>('all');
  const [activeFolder, setActiveFolder] = useState<string>('all');
  const [sort, setSort] = useState<SortOption>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selectMode, setSelectMode] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [uploadView, setUploadView] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  
  // Share drawer state — the open panel and the media picker are real routes so
  // a refresh, back button, or deep link always lands in the same place.
  const [shareSelection, setShareSelection] = useState<Set<string>>(new Set());
  const [shareMode, setShareMode] = useState<'full' | 'selected'>('full');
  const [shareSaving, setShareSaving] = useState(false);
  const [shareAction, setShareAction] = useState<ShareAction>(null);
  const sharePendingRef = useRef(false);
  const [shareDraftLoaded, setShareDraftLoaded] = useState(false);
  
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [isDraggingGlobal, setIsDraggingGlobal] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();

  const vaultBase = `/vault/${vaultId}`;
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const mediaId = normalizedPath.startsWith(`${vaultBase}/m/`)
    ? normalizedPath.slice(`${vaultBase}/m/`.length).split('/')[0]
    : undefined;
  const sharePath = `${vaultBase}/share`;
  const shareSelectPath = `${vaultBase}/share/select`;
  const settingsPath = `${vaultBase}/settings`;
  const logsPath = `${vaultBase}/settings/logs`;
  const archivePath = `${vaultBase}/archive`;
  const trashPath = `${vaultBase}/trash`;
  const shareDrawerOpen = normalizedPath === sharePath;
  const shareSelectRoute = normalizedPath === shareSelectPath;
  const settingsView = normalizedPath === settingsPath;
  const logsView = normalizedPath === logsPath;
  const archiveView = normalizedPath === archivePath;
  const trashView = normalizedPath === trashPath;
  const logsSecurityOnly = new URLSearchParams(location.search).get('category') === 'security';


  const filteredMedia = useMemo(() => {
    let items = [...vault.media];

    if (activeFolder === 'unfiled') items = items.filter((m) => !m.folderId);
    else if (activeFolder !== 'all') items = items.filter((m) => m.folderId === activeFolder);
    switch (filter) {
      case 'images': items = items.filter(isImageMedia); break;
      case 'videos': items = items.filter(isVideoMedia); break;
      case 'starred': items = items.filter(m => m.starred); break;
      case 'recent': items = items.slice(0, 6); break;
    }

    switch (sort) {
      case 'newest': items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()); break;
      case 'oldest': items.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()); break;
      case 'name': items.sort((a, b) => a.name.localeCompare(b.name)); break;
      case 'size': items.sort((a, b) => parseFloat(b.size) - parseFloat(a.size)); break;
    }
    return items;
  }, [vault.media, filter, sort, activeFolder]);

  // Sync preview index with mediaId in URL
  useEffect(() => {
    if (mediaId) {
      const idx = filteredMedia.findIndex(m => m.id === mediaId);
      if (idx !== -1) {
        setPreviewIndex(idx);
      } else {
        // If not found in filtered list, try finding in all media
        const allIdx = vault.media.findIndex(m => m.id === mediaId);
        if (allIdx !== -1) {
          // Reset filters to show the item
          setFilter('all');
          setPreviewIndex(allIdx);
        }
      }
    } else {
      setPreviewIndex(null);
    }
  }, [mediaId, filteredMedia, vault.media]);

  const updatePreviewUrl = (idx: number | null) => {
    if (idx !== null && filteredMedia[idx]) {
      navigate(`/vault/${vaultId}/m/${filteredMedia[idx].id}`);
    } else {
      navigate(`/vault/${vaultId}`);
    }
  };

  // Share draft persistence now lives in the Zustand store so it survives
  // navigation, refreshes, and offline transitions without sessionStorage.
  const shareUIRoute = shareDrawerOpen || shareSelectRoute;

  useEffect(() => {
    if (!shareUIRoute || shareDraftLoaded) return;

    const savedConfig = vault.shareConfig || { type: 'full', sharedIds: [] };
    const savedSelection = new Set(savedConfig.sharedIds || []);
    const restoreDraft =
      shareDraft?.mode === 'selected' &&
      (savedConfig.type !== 'selected' ||
        shareDraft.sharedIds.some((id) => !savedSelection.has(id)));

    // Hydrate the share editor once when a share route opens. Draft state lives
    // in the persisted store, so this has to run after the active route is known.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (restoreDraft && shareDraft) {
      setShareMode('selected');
      setShareSelection(new Set(shareDraft.sharedIds));
    } else {
      setShareMode(shareSelectRoute ? 'selected' : savedConfig.type || 'full');
      setShareSelection(savedSelection);
    }
    setShareDraftLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [shareUIRoute, shareSelectRoute, shareDraft, shareDraftLoaded, vault.shareConfig]);

  useEffect(() => {
    if (!shareUIRoute) return;
    if (shareMode === 'selected') {
      setShareDraft(vaultId, {
        mode: shareMode,
        sharedIds: Array.from(shareSelection),
        updatedAt: Date.now(),
      });
    } else {
      clearShareDraft(vaultId);
    }
  }, [shareMode, shareSelection, shareUIRoute, setShareDraft, clearShareDraft, vaultId]);

  const openShareDrawer = useCallback(() => {
    const config = vault.shareConfig || { type: 'full', sharedIds: [] };
    setShareMode(config.type || 'full');
    setShareSelection(new Set(config.sharedIds || []));
    setShareDraftLoaded(false);
    navigate(sharePath);
  }, [vault.shareConfig, navigate, sharePath]);

  const moveItemsToFolder = useCallback(async (ids: string[], folderId: string | null) => {
    if (ids.length === 0) return;
    try {
      await moveMediaToFolder(ids, folderId);
      setSelected(new Set());
      setSelectMode(false);
      showToast('success', ids.length === 1 ? 'Moved 1 item' : `Moved ${ids.length} items`);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Could not move media');
    }
  }, [moveMediaToFolder, setSelected, showToast]);

  const openVaultAsAdmin = useCallback(async () => {
    setMenuOpen(false);
    try {
      const result = await adminApi.loginFromVaultSession(vaultId);
      setAdminSession(result);
      showToast('success', 'Admin console session opened');
      navigate('/admin');
    } catch (error: unknown) {
      const code = error instanceof AdminApiError ? error.code : null;
      let message = 'Failed to open vault as admin';
      if (code === 'NOT_ADMIN') {
        message = 'This vault does not have admin access';
      } else if (code === 'ADMIN_AUTH_REQUIRED' || code === 'ADMIN_SESSION_EXPIRED') {
        message = 'Admin session expired. Sign in to the admin console first.';
      } else if (code === 'VAULT_DESTROYED') {
        message = 'This vault has been destroyed';
      } else if (error instanceof Error && error.message) {
        message = error.message;
      }
      showToast('error', message);
    }
  }, [navigate, vaultId, showToast]);

  const closeShareDrawer = useCallback(() => {
    setShareDraftLoaded(false);
    setShareAction(null);
    navigate(vaultBase);
  }, [navigate, vaultBase]);

  const openSharePicker = useCallback(() => {
    setShareMode('selected');
    navigate(shareSelectPath);
  }, [navigate, shareSelectPath]);

  const cancelSharePicker = useCallback(() => {
    const config = vault.shareConfig || { type: 'full', sharedIds: [] };
    setShareSelection(new Set(config.sharedIds || []));
    setShareMode(config.type || 'selected');
    setShareDraftLoaded(true);
    navigate(sharePath);
  }, [navigate, sharePath, vault.shareConfig]);

  const saveShareSelection = useCallback(async () => {
    if (sharePendingRef.current) return;
    // The picker route always saves "selected only", even on a cold deep link.
    const mode = shareSelectRoute ? 'selected' : shareMode;
    if (mode === 'selected' && shareSelection.size === 0) {
      showToast('error', 'Select at least one item to share');
      return;
    }
    sharePendingRef.current = true;
    setShareSaving(true);
    setShareAction('save');
    try {
      const payload = {
        shareEnabled: vault.shareEnabled ?? true,
        shareConfig: {
          type: mode,
          sharedIds: mode === 'selected' ? Array.from(shareSelection) : [],
        },
      };
      const res = await api.updateShareSettings(vaultId, payload);
      await onUpdateVault({
        ...vault,
        shareCode: res.shareCode,
        shareEnabled: res.shareEnabled,
        shareConfig: res.shareConfig,
      });
      showToast('success', mode === 'selected' 
        ? `Shared ${shareSelection.size} item(s)` 
        : 'Sharing full vault');
      clearShareDraft(vaultId);
      setShareDraftLoaded(true);
      navigate(sharePath);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update share settings');
    } finally {
      sharePendingRef.current = false;
      setShareSaving(false);
      setShareAction(null);
    }
  }, [vaultId, vault, shareMode, shareSelection, onUpdateVault, showToast, clearShareDraft, navigate, sharePath, shareSelectRoute]);

  const toggleShareEnabled = useCallback(async (enabled: boolean) => {
    if (sharePendingRef.current) return;
    sharePendingRef.current = true;
    setShareSaving(true);
    setShareAction(enabled ? 'enable' : 'disable');
    try {
      const payload = {
        shareEnabled: enabled,
        shareConfig: {
          type: shareMode,
          sharedIds: shareMode === 'selected' ? Array.from(shareSelection) : [],
        },
      };
      const res = await api.updateShareSettings(vaultId, payload);
      await onUpdateVault({
        ...vault,
        shareCode: res.shareCode,
        shareEnabled: res.shareEnabled,
        shareConfig: res.shareConfig,
      });
      showToast('success', enabled ? 'Share link enabled' : 'Share link disabled');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update share settings');
    } finally {
      sharePendingRef.current = false;
      setShareSaving(false);
      setShareAction(null);
    }
  }, [vaultId, vault, shareMode, shareSelection, onUpdateVault, showToast]);

  const toggleStar = useCallback(async (id: string) => {
    await onToggleStar(id);
  }, [onToggleStar]);

  const handleCreateFolder = useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name || creatingFolder) return;

    setCreatingFolder(true);
    try {
      await createFolder(name);
      setNewFolderName('');
      setCreateFolderOpen(false);
      showToast('success', `Folder "${name}" created`);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Could not create folder');
    } finally {
      setCreatingFolder(false);
    }
  }, [createFolder, creatingFolder, newFolderName, showToast]);

  const deleteMedia = useCallback(async (ids: string[]) => {
    await onRemoveMedia(ids);
    setSelected(new Set());
    setSelectMode(false);
    showToast('success', `${ids.length} item(s) moved to Trash`);
  }, [onRemoveMedia, setSelected, showToast]);

  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);

  const handleGlobalDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingGlobal(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setDroppedFiles(Array.from(e.dataTransfer.files));
      setUploadView(true);
    }
  }, []);

  const counts = useMemo(() => ({
    all: vault.media.length,
    images: vault.media.filter(m => m.type === 'image').length,
    videos: vault.media.filter(m => m.type === 'video').length,
    starred: vault.media.filter(m => m.starred).length,
    recent: Math.min(vault.media.length, 6),
  }), [vault.media]);

  // Shared IDs from vault's shareConfig (source of truth for what's currently shared)
  const sharedIds = useMemo(() => vault.shareConfig?.sharedIds || [], [vault.shareConfig]);

  const toggleShareItem = useCallback((id: string) => {
    setShareSelection(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectItem = useCallback((id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      // Tapping the last selected item off leaves selection mode, matching
      // native photo pickers. "Deselect all" in the bar keeps the mode open.
      if (next.size === 0) setSelectMode(false);
      return next;
    });
  }, [setSelected]);

  const startSelection = useCallback((id: string) => {
    setSelectMode(true);
    setSelected(new Set([id]));
  }, [setSelected]);

  const rangeSelect = useCallback((ids: string[]) => {
    setSelectMode(true);
    setSelected(new Set(ids));
  }, [setSelected]);

  const addToSelection = useCallback((id: string) => {
    setSelected(prev => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, [setSelected]);

  const selectAll = useCallback(() => {
    setSelectMode(true);
    setSelected(new Set(filteredMedia.map((item) => item.id)));
  }, [filteredMedia, setSelected]);

  const deselectAll = useCallback(() => {
    setSelected(new Set());
  }, [setSelected]);

  const exitSelectionMode = useCallback(() => {
    setSelectMode(false);
    setSelected(new Set());
  }, [setSelected]);

  // Desktop selection shortcuts: Ctrl/Cmd+A selects everything currently
  // filtered; Escape leaves selection mode.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) return;
      }
      if (e.key === 'Escape' && selectMode) {
        e.preventDefault();
        exitSelectionMode();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && !previewIndex && !uploadView && !shareDrawerOpen && !shareSelectRoute && !menuOpen) {
        e.preventDefault();
        selectAll();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectMode, exitSelectionMode, selectAll, previewIndex, uploadView, shareDrawerOpen, shareSelectRoute, menuOpen]);

  if (uploadView) {
    const handleUpload = async (
      files: File[],
      onProgress?: Parameters<typeof onUploadMedia>[1],
      options?: Parameters<typeof onUploadMedia>[2],
    ) => {
      const result = await onUploadMedia(files, onProgress, options);
      if (!result?.failed) {
        showToast(
          'success',
          result?.queued
            ? `${files.length} file(s) queued — they will upload when you are back online`
            : result?.pending
              ? `${files.length} file(s) uploaded; ${result.pending} still processing`
              : `${files.length} file(s) uploaded`,
        );
      }
      return result ?? { failed: 0 };
    };

    if (uploadV2Enabled) {
      return (
        <UploadViewV2
          vaultId={vaultId}
          initialFiles={droppedFiles}
          folders={vault.folders}
          initialFolderId={activeFolder === 'all' || activeFolder === 'unfiled' ? null : activeFolder}
          onClose={() => { setUploadView(false); setDroppedFiles([]); }}
          onUpload={handleUpload}
        />
      );
    }

    return (
      <UploadView
        initialFiles={droppedFiles}
        folders={vault.folders}
        initialFolderId={activeFolder === 'all' || activeFolder === 'unfiled' ? null : activeFolder}
        onClose={() => { setUploadView(false); setDroppedFiles([]); }}
        onUpload={handleUpload}
      />
    );
  }

  if (trashView) {
    return (
      <TrashView
        vaultId={vaultId}
        vaultName={vault.name}
        onBack={() => navigate(vaultBase)}
      />
    );
  }

  if (archiveView) {
    return (
      <ArchiveView
        vaultId={vaultId}
        vaultName={vault.name}
        onBack={() => navigate(settingsPath)}
      />
    );
  }

  if (logsView) {
    return <VaultLogsView
      vaultId={vaultId}
      vaultName={vault.name}
      initialCategory={logsSecurityOnly ? 'security' : 'all'}
      onBack={() => navigate(settingsPath)}
    />;
  }

  if (settingsView) {
    return <VaultSettingsView
      vault={vault}
      onUpdate={onUpdateVault}
      onClose={() => navigate(vaultBase)}
      onOpenLogs={(category = 'all') => navigate(category === 'security' ? `${logsPath}?category=security` : logsPath)}
      onOpenTrash={() => navigate(trashPath)}
      onDeleteAll={onClearAllMedia}
      onDestroyVault={onDeleteVault}
      onRevokeAccess={onRevokeAccess}
    />;
  }

  if (previewIndex !== null && filteredMedia[previewIndex]) {
    return (
      <MediaPreview
        item={filteredMedia[previewIndex]}
        onClose={() => updatePreviewUrl(null)}
        onNext={() => updatePreviewUrl(previewIndex + 1)}
        onPrev={() => updatePreviewUrl(previewIndex - 1)}
        hasNext={previewIndex < filteredMedia.length - 1}
        hasPrev={previewIndex > 0}
        currentIndex={previewIndex}
        totalCount={filteredMedia.length}
      />
    );
  }

  const filterTabs: { key: FilterOption; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'images', label: 'Photos', count: counts.images },
    { key: 'videos', label: 'Videos', count: counts.videos },
    { key: 'starred', label: 'Starred', count: counts.starred },
  ];

  return (
    <div
      className={`relative flex h-dvh-app flex-col bg-vault-bg ${theme === 'dark' ? 'vault-gallery-theme' : ''}`}
      onDragOver={e => {
        e.preventDefault();
        if (Array.from(e.dataTransfer.types).includes('Files')) setIsDraggingGlobal(true);
      }}
      onDragLeave={e => {
        if (e.currentTarget === e.target) setIsDraggingGlobal(false);
      }}
      onDrop={handleGlobalDrop}
    >
      <AnimatePresence>
        {isDraggingGlobal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-[60] bg-vault-accent/10 backdrop-blur-sm flex items-center justify-center pointer-events-none"
          >
            <div className="p-8 border-2 border-dashed border-vault-accent bg-vault-bg/90 flex flex-col items-center gap-4">
              <Upload size={48} className="text-vault-accent animate-bounce" />
              <p className="text-xl font-bold text-vault-text">Drop files to upload</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <VaultToolbar
        vaultName={vault.name}
        onLock={onLock}
        onUpload={() => setUploadView(true)}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpen(!menuOpen)}
        onShare={() => { openShareDrawer(); setMenuOpen(false); }}
        theme={theme}
        onToggleTheme={() => { setTheme(theme === 'dark' ? 'light' : 'dark'); setMenuOpen(false); }}
        onOpenSettings={() => { navigate(settingsPath); setMenuOpen(false); }}
        isAdmin={Boolean(vault.isAdmin)}
        onOpenAsAdmin={() => void openVaultAsAdmin()}
        trashCount={vault.trashCount ?? 0}
        onOpenTrash={() => { navigate(trashPath); setMenuOpen(false); }}
        filter={filter}
        onFilterChange={(next) => {
          setFilter(next);
          if (selectMode) setSelected(new Set());
        }}
        filterTabs={filterTabs}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        selectMode={selectMode}
        onToggleSelectMode={() => {
          setSelected(new Set());
          setSelectMode((current) => !current);
        }}
        selectedCount={selected.size}
        totalCount={filteredMedia.length}
        onSelectAll={selectAll}
        onDeselectAll={deselectAll}
        onStarSelected={() => {
          selected.forEach((id) => {
            const item = vault.media.find((entry) => entry.id === id);
            if (item && !item.starred) void toggleStar(id);
          });
          setSelected(new Set());
        }}
        onRemoveSelected={() => setConfirmBulkDelete(true)}
      />

      <div className="flex min-w-0 items-center gap-2 border-b border-vault-border px-page py-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto no-scrollbar" role="tablist" aria-label="Folders">
          <FolderChip active={activeFolder === 'all'} label="All" dropFolderId={null} onClick={() => setActiveFolder('all')} onDropIds={(ids) => void moveItemsToFolder(ids, null)} />
          <FolderChip active={activeFolder === 'unfiled'} label="Unfiled" dropFolderId={null} onClick={() => setActiveFolder('unfiled')} onDropIds={(ids) => void moveItemsToFolder(ids, null)} />
          {vault.folders?.map((folder) => (
            <FolderChip
              key={folder.folderId}
              active={activeFolder === folder.folderId}
              label={folder.name}
              dropFolderId={folder.folderId}
              onClick={() => setActiveFolder(folder.folderId)}
              onDropIds={(ids) => void moveItemsToFolder(ids, folder.folderId)}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => setCreateFolderOpen(true)}
          aria-label="Create folder"
          title="Create folder"
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-vault-border bg-vault-surface text-vault-text transition-colors hover:bg-vault-elevated"
        >
          <FolderPlus size={16} />
        </button>
        <label className="sr-only" htmlFor="vault-sort">Sort media</label>
        <select
          id="vault-sort"
          value={sort}
          onChange={(event) => setSort(event.target.value as SortOption)}
          className="h-9 max-w-[108px] flex-shrink-0 rounded-full border border-vault-border bg-vault-surface px-2 text-[10px] text-vault-text outline-none focus:border-vault-accent"
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name">Name</option>
          <option value="size">Largest</option>
        </select>
        {isMobile && (
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-label="Open media filters"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-vault-elevated text-vault-text transition-colors hover:bg-vault-border"
          >
            <SlidersHorizontal size={16} />
          </button>
        )}
      </div>

      <div className={`flex-1 overflow-y-auto overscroll-contain ${shareSelectRoute ? 'pb-16' : ''}`}>
        {shareSelectRoute && (
          <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-vault-border bg-vault-surface/95 px-page py-3 backdrop-blur">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center bg-vault-accent/10 text-vault-accent">
              <Share2 size={17} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-vault-text">Select media to share</p>
              <p className="mt-1 truncate text-[10px] text-vault-muted">
                Only checked items will be visible through the public link.
              </p>
            </div>
            <button
              onClick={() => navigate(sharePath)}
              className="flex min-h-11 flex-shrink-0 items-center gap-2 border border-vault-border px-3 text-[10px] font-medium text-vault-text transition-colors hover:bg-vault-elevated"
            >
              <ArrowLeft size={12} />
              Share settings
            </button>
          </div>
        )}
        <MediaGrid
          items={filteredMedia}
          viewMode={viewMode}
          sharedIds={sharedIds}
          shareMode={shareMode}
          shareSelection={shareSelection}
          showShareCheckboxes={shareSelectRoute}
          onToggleShareItem={toggleShareItem}
          selectMode={selectMode && !shareSelectRoute}
          selected={selected}
          onToggleSelectItem={toggleSelectItem}
          onStartSelection={startSelection}
          onRangeSelect={rangeSelect}
          onAddToSelection={addToSelection}
          onPreview={updatePreviewUrl}
          onToggleStar={toggleStar}
          onUpload={() => setUploadView(true)}
          onDropToFolder={(folderId, ids) => { void moveItemsToFolder(ids, folderId); }}
        />
      </div>

      {isMobile && (
        <BottomSheet
          open={filtersOpen}
          onOpenChange={setFiltersOpen}
          title="Filter media"
          className="vault-gallery-theme"
          bodyClassName="space-y-4 px-4 pb-5"
          useHistory={false}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label="Media category">
            {[...filterTabs, { key: 'recent' as const, label: 'Recent', count: counts.recent }].map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-pressed={filter === tab.key}
                onClick={() => {
                  setFilter(tab.key);
                  setFiltersOpen(false);
                }}
                className={`min-h-10 rounded-full border px-4 text-xs font-medium transition-colors ${
                  filter === tab.key
                    ? 'border-white/20 bg-black/45 text-vault-text shadow-inner backdrop-blur-md'
                    : 'border-transparent bg-vault-elevated text-vault-muted hover:text-vault-text'
                }`}
              >
                {tab.label} {tab.count}
              </button>
            ))}
          </div>
        </BottomSheet>
      )}

      <BottomSheet
        open={createFolderOpen}
        onOpenChange={setCreateFolderOpen}
        title="Create folder"
        description="Add a folder to organize your media."
        preventAutoFocus
        useHistory={false}
        className="vault-gallery-theme"
        bodyClassName="pb-5"
      >
        <form className="space-y-3" onSubmit={(event) => void handleCreateFolder(event)}>
          <label className="sr-only" htmlFor="new-vault-folder-name">Folder name</label>
          <input
            id="new-vault-folder-name"
            value={newFolderName}
            onChange={(event) => setNewFolderName(event.target.value)}
            placeholder="Folder name"
            aria-label="Folder name"
            autoComplete="off"
            className="min-h-11 w-full border border-vault-border bg-vault-elevated px-3 text-sm text-vault-text placeholder:text-vault-muted/60 focus:border-vault-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newFolderName.trim() || creatingFolder}
            className="min-h-11 w-full bg-vault-accent px-4 text-sm font-medium text-vault-bg transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {creatingFolder ? 'Creating…' : 'Create folder'}
          </button>
        </form>
      </BottomSheet>

      <SelectionBar
        shareMode={shareSelectRoute ? 'selected' : 'full'}
        shareSelectionCount={shareSelection.size}
        shareSaving={shareAction === 'save'}
        shareBusy={shareSaving}
        onCancelShareSelection={cancelSharePicker}
        onSaveShareSelection={() => { void saveShareSelection(); }}
      />

      <ShareDrawer
        open={shareDrawerOpen}
        onClose={closeShareDrawer}
        vault={vault}
        shareMode={shareMode}
        setShareMode={setShareMode}
        shareSelection={shareSelection}
        shareSaving={shareSaving}
        shareAction={shareAction}
        onToggleShare={toggleShareEnabled}
        onSaveSelection={saveShareSelection}
        onSelectMedia={openSharePicker}
        publicLink={vault.shareCode ? `${window.location.origin}/shared/${vault.shareCode}` : ''}
      />

      <DangerConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`Move ${selected.size} item${selected.size === 1 ? '' : 's'} to Trash?`}
        description="Deleted media stays in Trash for 30 days. You can restore it before it expires, or delete it permanently from Trash."
        consequences={[
          `${selected.size} item${selected.size === 1 ? '' : 's'} will leave the vault and appear in Trash`,
          'Items can be restored within 30 days',
          'Delete now from Trash removes them permanently',
        ]}
        phrase="TRASH"
        confirmLabel="Move to Trash"
        onConfirm={() => { void deleteMedia([...selected]); setConfirmBulkDelete(false); }}
      />
    </div>
  );
}

function readDroppedMediaIds(event: React.DragEvent): string[] {
  const raw = event.dataTransfer.getData('application/x-vault-media') || event.dataTransfer.getData('text/plain');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string' && id.length > 0);
  } catch {
    /* comma-separated fallback */
  }
  return raw.split(',').map((id) => id.trim()).filter(Boolean);
}

function FolderChip({
  label,
  active,
  dropFolderId,
  onClick,
  onDropIds,
}: {
  label: string;
  active: boolean;
  dropFolderId: string | null;
  onClick: () => void;
  onDropIds: (ids: string[]) => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-folder-drop-target={dropFolderId ?? ''}
      onClick={onClick}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const ids = readDroppedMediaIds(event);
        if (ids.length > 0) onDropIds(ids);
      }}
      className={`min-h-9 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${
        active
          ? 'border border-white/20 bg-black/45 text-vault-text shadow-inner backdrop-blur-md'
          : 'border border-transparent bg-vault-elevated text-vault-muted hover:text-vault-text'
      }`}
    >
      {label}
    </button>
  );
}
