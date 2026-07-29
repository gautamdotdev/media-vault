import { useState, useEffect, useCallback } from 'react';
import { Routes, Route, useNavigate, useLocation, Navigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { HomeView } from '@/components/vault/HomeView';
import { CreateVaultView } from '@/components/vault/CreateVaultView';
import { AccessVaultView } from '@/components/vault/AccessVaultView';
import { VaultInteriorView } from '@/components/vault/VaultInteriorView';
import { SharedVaultView } from '@/components/vault/SharedVaultView';
import { ToastProvider } from '@/components/vault/Toast';
import { api } from '@/lib/api';
import { db, initDB } from '@/lib/db';
import { queueOperation, syncAllVaultsFromServer } from '@/lib/sync';
import type { VaultMap, Vault } from '@/components/vault/types';
import { NetworkStatusIndicator, OfflineBanner } from '@/components/NetworkStatusIndicator';
import { uploadFilesToCloudinary } from '@/lib/cloudinaryUpload';
import './App.css';

const THEME_KEY = 'vaultdrop-theme';

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [theme, setTheme] = useState('dark');
  const [vaults, setVaults] = useState<VaultMap>({});
  const [knownVaultIds, setKnownVaultIds] = useState<string[]>([]);
  const [unlockedPasswords, setUnlockedPasswords] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      await initDB();

      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme) setTheme(savedTheme);

      const savedVaultIds = await db.getSetting('knownVaultIds');
      let vaultIds: string[] = [];
      if (savedVaultIds && Array.isArray(savedVaultIds)) {
        vaultIds = savedVaultIds.filter((item): item is string => typeof item === 'string');
        setKnownVaultIds(vaultIds);
      }

      const savedPasswords = await db.getSetting('unlockedPasswords');
      let passwords: Record<string, string> = {};
      if (savedPasswords && typeof savedPasswords === 'object') {
        passwords = savedPasswords;
        setUnlockedPasswords(passwords);
      }

      if (vaultIds.length > 0) {
        try {
          const storedVaults = await db.getVaults();
          const storedVaultMap: VaultMap = {};
          Object.values(storedVaults).forEach(v => { storedVaultMap[v.id] = v; });
          setVaults(storedVaultMap);

          const syncedVaults = await syncAllVaultsFromServer(vaultIds, passwords);
          if (syncedVaults.length > 0) {
            const mergedVaults = { ...storedVaultMap };
            syncedVaults.forEach(v => { mergedVaults[v.id] = v; });
            setVaults(mergedVaults);
            await db.saveVaults(mergedVaults);
          }
        } catch (err) {
          console.error('Failed to load vaults during init:', err);
          const basicVaults = await db.getVaults();
          const vaultMap: VaultMap = {};
          Object.values(basicVaults).forEach(v => { vaultMap[v.id] = v; });
          setVaults(vaultMap);
        }
      } else {
        const storedVaults = await db.getVaults();
        const vaultMap: VaultMap = {};
        Object.values(storedVaults).forEach(v => { vaultMap[v.id] = v; });
        setVaults(vaultMap);
      }

      setIsLoading(false);
    };

    init();
  }, []);

  useEffect(() => {
    document.documentElement.className = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    db.setSetting('knownVaultIds', knownVaultIds);
  }, [knownVaultIds]);

  useEffect(() => {
    db.setSetting('unlockedPasswords', unlockedPasswords);
  }, [unlockedPasswords]);

  const rememberVault = useCallback((id: string, password?: string) => {
    setKnownVaultIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    if (password) {
      setUnlockedPasswords((prev) => ({ ...prev, [id]: password }));
    }
  }, []);

  const handleOpenVault = useCallback(async (id: string, password?: string) => {
    if (password) {
      const unlocked = await api.accessVault(id, password);
      setVaults((prev) => ({ ...prev, [id]: unlocked }));
      await db.saveVault(unlocked);
      rememberVault(id, password);
    }
    navigate(`/vault/${id}`);
  }, [rememberVault]);

  const handleLock = useCallback((id?: string) => {
    if (id) {
      setUnlockedPasswords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
    navigate('/');
  }, []);

  const handleRevokeAccess = useCallback(async (id: string) => {
    setKnownVaultIds((prev) => prev.filter((vid) => vid !== id));
    setUnlockedPasswords((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    await db.deleteVault(id);
    navigate('/');
  }, []);

  const handleRefresh = useCallback(async (id: string) => {
    const password = unlockedPasswords[id];
    if (!password) return;
    const refreshed = await api.accessVault(id, password);
    setVaults((prev) => ({ ...prev, [id]: refreshed }));
    await db.saveVault(refreshed);
  }, [unlockedPasswords]);

  const handleUpdateVault = useCallback(async (id: string, vault: Vault) => {
    let saved: Vault;
    if (navigator.onLine) {
      saved = await api.saveVault(id, vault);
    } else {
      saved = vault;
      await queueOperation('update', id, vault);
    }
    setVaults((prev) => ({ ...prev, [id]: saved }));
    await db.saveVault(saved);
  }, []);

  const handleDeleteVault = useCallback(async (id: string) => {
    if (navigator.onLine) {
      await api.deleteVault(id);
    } else {
      await queueOperation('delete', id, {});
    }
    setVaults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    await db.deleteVault(id);
    setKnownVaultIds((prev) => prev.filter((vid) => vid !== id));
    setUnlockedPasswords((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    navigate('/');
  }, []);

  const handleClearAllMedia = useCallback(async (id: string) => {
    let cleared: Vault;
    if (navigator.onLine) {
      cleared = await api.clearAllMedia(id);
    } else {
      const current = vaults[id];
      if (!current) return;
      cleared = { ...current, media: [] };
      await queueOperation('clear-media', id, {});
    }
    setVaults((prev) => ({ ...prev, [id]: cleared }));
    await db.saveVault(cleared);
  }, [vaults]);

  const handleRemoveMedia = useCallback(async (id: string, mediaIds: string[]) => {
    let updated: Vault;
    if (navigator.onLine) {
      updated = await api.removeMedia(id, mediaIds);
    } else {
      const current = vaults[id];
      if (!current) return;
      updated = { ...current, media: current.media.filter((m) => !mediaIds.includes(m.id)) };
      await queueOperation('delete-media', id, { ids: mediaIds });
    }
    setVaults((prev) => ({ ...prev, [id]: updated }));
    await db.saveVault(updated);
  }, [vaults]);

  const handleToggleStar = useCallback(async (id: string, mediaId: string) => {
    let updated: Vault;
    if (navigator.onLine) {
      updated = await api.toggleStar(id, mediaId);
    } else {
      const current = vaults[id];
      if (!current) return;
      updated = {
        ...current,
        media: current.media.map((m) =>
          m.id === mediaId ? { ...m, starred: !m.starred } : m
        ),
      };
      await queueOperation('toggle-star', id, { mediaId });
    }
    setVaults((prev) => ({ ...prev, [id]: updated }));
    await db.saveVault(updated);
  }, [vaults]);

  const handleUploadMedia = useCallback(async (
    id: string,
    files: File[],
    onProgress?: (fileIndex: number, percent: number, bytesLoaded: number, bytesTotal: number) => void
  ) => {
    let updated: Vault;
    if (navigator.onLine) {
      // Upload directly to Cloudinary under media-vault/<vaultId>/
      const signature = await api.getUploadSignature({ folder: `media-vault/${id}`, resourceType: 'auto' });
      
      const uploadedMedia = await uploadFilesToCloudinary(
        files,
        signature,
        (fileIndex, progress) => {
          onProgress?.(fileIndex, progress.percentage, progress.loaded, progress.total);
        }
      );
      
      updated = await api.addMediaToVault(id, uploadedMedia);
    } else {
      const current = vaults[id];
      if (!current) return;
      updated = current;
      await queueOperation('upload', id, { files: files.map(f => f.name) });
    }
    setVaults((prev) => ({ ...prev, [id]: updated }));
    await db.saveVault(updated);
  }, [vaults]);

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-vault-bg text-vault-text">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-2 border-vault-accent border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm font-medium tracking-widest uppercase opacity-50">Opening Vaults...</p>
        </div>
      </div>
    );
  }

  return (
    <ToastProvider>
      <div className="h-screen flex flex-col bg-vault-bg text-vault-text overflow-hidden">
        <OfflineBanner />
        <NetworkStatusIndicator />
        <div className="flex-1 overflow-hidden">
          <AnimatePresence>
            <Routes location={location} key={location.pathname.split('/')[1]}>
              <Route path="/" element={
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
                  <HomeView vaults={vaults} onOpenVault={handleOpenVault} onNavigate={(v) => navigate(v === 'home' ? '/' : `/${v}`)} />
                </motion.div>
              } />
              <Route path="/create" element={
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
                  <CreateVaultView
                    onBack={() => navigate('/')}
                    onOpenVault={handleOpenVault}
                    onVaultCreated={rememberVault}
                    vaults={vaults}
                    setVaults={setVaults}
                  />
                </motion.div>
              } />
              <Route path="/access" element={
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
                  <AccessVaultView onBack={() => navigate('/')} onUnlock={handleOpenVault} onNavigate={(v) => navigate(`/${v}`)} vaults={vaults} />
                </motion.div>
              } />
              <Route path="/vault/:id" element={<VaultRouteWrapper
                vaults={vaults}
                onLock={handleLock}
                onRevokeAccess={handleRevokeAccess}
                onRefresh={handleRefresh}
                onUpdateVault={handleUpdateVault}
                onDeleteVault={handleDeleteVault}
                onClearAllMedia={handleClearAllMedia}
                onRemoveMedia={handleRemoveMedia}
                onToggleStar={handleToggleStar}
                onUploadMedia={handleUploadMedia}
                theme={theme}
                setTheme={setTheme}
                unlockedPasswords={unlockedPasswords}
              />}>
                <Route path="m/:mediaId" element={<div />} />
              </Route>

              <Route path="/shared/:shareCode" element={
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
                  <SharedVaultView />
                </motion.div>
              } />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AnimatePresence>
        </div>
      </div>
    </ToastProvider>
  );
}

interface VaultRouteWrapperProps {
  vaults: VaultMap;
  onLock: (id?: string) => void;
  onRevokeAccess: (id: string) => void;
  onRefresh: (id: string) => Promise<void>;
  onUpdateVault: (id: string, vault: Vault) => Promise<void>;
  onDeleteVault: (id: string) => Promise<void>;
  onClearAllMedia: (id: string) => Promise<void>;
  onRemoveMedia: (id: string, mediaIds: string[]) => Promise<void>;
  onToggleStar: (id: string, mediaId: string) => Promise<void>;
  onUploadMedia: (id: string, files: File[], onProgress?: (fileIndex: number, percent: number, bytesLoaded: number, bytesTotal: number) => void) => Promise<void>;
  theme: string;
  setTheme: (t: string) => void;
  unlockedPasswords: Record<string, string>;
}

function VaultRouteWrapper({
  vaults,
  onLock,
  onRevokeAccess,
  onRefresh,
  onUpdateVault,
  onDeleteVault,
  onClearAllMedia,
  onRemoveMedia,
  onToggleStar,
  onUploadMedia,
  theme,
  setTheme,
}: VaultRouteWrapperProps) {
  const { id } = useParams();
  const vault = vaults[id || ''];

  if (!id || !vault) {
    return <Navigate to="/" replace />;
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
      <VaultInteriorView
        vaultId={id}
        vault={vault}
        onLock={() => onLock(id)}
        onRevokeAccess={() => onRevokeAccess(id)}
        onRefresh={async () => { await onRefresh(id); }}
        onUpdateVault={async (v: Vault) => { await onUpdateVault(id, v); }}
        theme={theme}
        setTheme={setTheme}
        onDeleteVault={async () => { await onDeleteVault(id); }}
        onClearAllMedia={async () => { await onClearAllMedia(id); }}
        onRemoveMedia={async (ids: string[]) => { await onRemoveMedia(id, ids); }}
        onToggleStar={async (mediaId: string) => { await onToggleStar(id, mediaId); }}
        onUploadMedia={async (files: File[], onProgress) => { await onUploadMedia(id, files, onProgress); }}
      />
    </motion.div>
  );
}