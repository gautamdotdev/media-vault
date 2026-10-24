import { useState, useEffect, useCallback } from 'react';
import { Routes, Route, useNavigate, useLocation, Navigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { QueryClientProvider } from '@tanstack/react-query';
import { HomeView } from '@/components/vault/HomeView';
import { CreateVaultView } from '@/components/vault/CreateVaultView';
import { AccessVaultView } from '@/components/vault/AccessVaultView';
import { VaultInteriorView } from '@/components/vault/VaultInteriorView';
import { SharedVaultView } from '@/components/vault/SharedVaultView';
import { ToastProvider } from '@/components/vault/Toast';
import { PendingOperationsIndicator } from '@/components/vault/PendingOperationsIndicator';
import { api } from '@/lib/api';
import { db, initDB } from '@/lib/db';
import { syncAllVaultsFromServer, syncPendingOperations } from '@/lib/sync';
import { getSession, setSession, clearSession } from '@/lib/session';
import { saveOfflineVerifier, verifyOfflinePassword } from '@/lib/offlineAuth';
import { resumePendingUploads } from '@/lib/cloudinaryUpload';
import { requestPersistentStorage } from '@/lib/upload/offlineUploadStore';
import { hydrateQueryCache, queryClient, startQueryCachePersistence } from '@/lib/queryClient';
import { useVaultStore } from '@/stores/useVaultStore';
import type { Vault, VaultMap } from '@/components/vault/types';
import { NetworkStatusIndicator, OfflineBanner } from '@/components/NetworkStatusIndicator';
import './App.css';

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();

  const theme = useVaultStore((state) => state.theme);
  const vaults = useVaultStore((state) => state.vaults);
  const setVaults = useVaultStore((state) => state.setVaults);
  const upsertVault = useVaultStore((state) => state.upsertVault);
  const knownVaultIds = useVaultStore((state) => state.knownVaultIds);
  const setKnownVaultIds = useVaultStore((state) => state.setKnownVaultIds);
  const addKnownVault = useVaultStore((state) => state.addKnownVault);
  const setSessionToken = useVaultStore((state) => state.setSessionToken);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      setIsLoading(true);
      await initDB();
      await hydrateQueryCache();
      startQueryCachePersistence();

      // Remove the legacy plaintext password cache. Offline unlock now uses a
      // PBKDF2 verifier and sessions use short-lived server-issued tokens.
      await db.setSetting('unlockedPasswords', null);

      let vaultIds = knownVaultIds;
      if (!vaultIds.length) {
        const legacyIds = await db.getSetting('knownVaultIds');
        if (Array.isArray(legacyIds)) {
          vaultIds = legacyIds.filter((item): item is string => typeof item === 'string');
          setKnownVaultIds(vaultIds);
        }
      }

      const storedVaults = await db.getVaults();
      const storedVaultMap: VaultMap = {};
      Object.values(storedVaults).forEach((vault) => {
        storedVaultMap[vault.id] = vault;
      });
      if (!cancelled) setVaults(storedVaultMap);

      if (vaultIds.length > 0) {
        try {
          const syncedVaults = await syncAllVaultsFromServer(vaultIds);
          if (!cancelled && syncedVaults.length > 0) {
            const mergedVaults = { ...storedVaultMap };
            syncedVaults.forEach((vault) => {
              mergedVaults[vault.id] = vault;
            });
            setVaults(mergedVaults);
            await db.saveVaults(mergedVaults);
          }
        } catch (error) {
          console.error('Failed to sync vaults during init:', error);
        }
      }

      if (!cancelled) setIsLoading(false);
    };

    void init();
    return () => {
      cancelled = true;
    };
    // Initial hydration only. Store actions are stable references.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const resume = async () => {
      if (!navigator.onLine) return;
      await requestPersistentStorage();
      await resumePendingUploads(async (vaultId, media) => {
        const updated = await api.addMediaToVault(vaultId, [media]);
        upsertVault(updated);
        await db.saveVault(updated);
      });
      await syncPendingOperations();
    };

    void resume();
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [upsertVault]);

  useEffect(() => {
    document.documentElement.className = theme;
  }, [theme]);

  useEffect(() => {
    void db.setSetting('knownVaultIds', knownVaultIds);
  }, [knownVaultIds]);

  const handleOpenVault = useCallback(async (
    id: string,
    password?: string,
    session?: { token: string; expiresAt: string; vault?: Vault },
  ): Promise<{ pendingToken: string; vaultId: string } | void> => {
    if (session?.token) {
      setSession(id, session.token, session.expiresAt);
      setSessionToken(id, session.token);
      if (session.vault) {
        upsertVault(session.vault);
        await db.saveVault(session.vault);
      }
      addKnownVault(id);
      navigate(`/vault/${id}`);
      return;
    }

    if (password) {
      if (!navigator.onLine) {
        const local = vaults[id] ?? (await db.getVault(id));
        if (!local) {
          throw new Error('This vault is not available offline. Unlock it once while online first.');
        }
        const verified = await verifyOfflinePassword(id, password);
        if (!verified) {
          throw new Error('Offline unlock failed. Use the password last verified on this device.');
        }
        upsertVault(local);
        addKnownVault(id);
        navigate(`/vault/${id}`);
        return;
      }

      const result = await api.accessVault(id, password);

      if (result.biometricRequired && result.pendingToken) {
        // The password is verified at this point, so offline unlock can still
        // work with a PBKDF2 verifier even though biometrics cannot run offline.
        await saveOfflineVerifier(id, password);
        return { pendingToken: result.pendingToken, vaultId: id };
      }

      if (!result.vault || !result.token || !result.expiresAt) {
        throw new Error('Vault could not be unlocked');
      }

      setSession(id, result.token, result.expiresAt);
      setSessionToken(id, result.token);
      await saveOfflineVerifier(id, password);
      upsertVault(result.vault);
      await db.saveVault(result.vault);
      addKnownVault(id);
      navigate(`/vault/${id}`);
      return;
    }

    // No password: only continue if the tab still holds a valid session.
    const existing = getSession(id);
    if (!existing) {
      navigate('/access');
      return;
    }

    const local = vaults[id] ?? (await db.getVault(id));
    if (local) {
      upsertVault(local);
      navigate(`/vault/${id}`);
      return;
    }

    try {
      const refreshed = await api.getVaultBySession(id);
      upsertVault(refreshed);
      await db.saveVault(refreshed);
      navigate(`/vault/${id}`);
    } catch {
      clearSession(id);
      setSessionToken(id, null);
      navigate('/access');
    }
  }, [addKnownVault, navigate, setSessionToken, upsertVault, vaults]);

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
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <div className="h-screen flex flex-col bg-vault-bg text-vault-text overflow-hidden">
          <OfflineBanner />
          <NetworkStatusIndicator />
          <PendingOperationsIndicator />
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
                      onVaultCreated={addKnownVault}
                    />
                  </motion.div>
                } />
                <Route path="/access" element={
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
                    <AccessVaultView onBack={() => navigate('/')} onUnlock={handleOpenVault} onNavigate={(v) => navigate(`/${v}`)} vaults={vaults} />
                  </motion.div>
                } />
                <Route path="/vault/:id" element={<VaultRouteWrapper />}>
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
    </QueryClientProvider>
  );
}

function VaultRouteWrapper() {
  const { id } = useParams();
  const vault = useVaultStore((state) => (id ? state.vaults[id] : undefined));

  if (!id || !vault) {
    return <Navigate to="/" replace />;
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
      <VaultInteriorView vaultId={id} />
    </motion.div>
  );
}
