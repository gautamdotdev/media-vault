import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { db } from "@/lib/db";
import { queryClient } from "@/lib/queryClient";
import { clearSession } from "@/lib/session";
import { clearOfflineVerifier } from "@/lib/offlineAuth";
import { queueOperation } from "@/lib/sync";
import { queueFilesForLaterUpload, uploadFilesToCloudinary } from "@/lib/cloudinaryUpload";
import { uploadV2Files } from "@/lib/upload/v2/uploadV2Engine";
import { uploadV2Enabled } from "@/lib/upload/uploadConfig";
import type { UploadProgress, UploadStage } from "@/lib/upload/uploadEngine";
import { useVaultStore } from "@/stores/useVaultStore";
import type { Vault } from "@/components/vault/types";

export function useVaultActions(vaultId: string) {
  const navigate = useNavigate();

  const upsertVault = useVaultStore((state) => state.upsertVault);
  const removeVault = useVaultStore((state) => state.removeVault);
  const removeKnownVault = useVaultStore((state) => state.removeKnownVault);
  const setSessionToken = useVaultStore((state) => state.setSessionToken);

  const currentVault = useCallback((): Vault | undefined => {
    return useVaultStore.getState().vaults[vaultId];
  }, [vaultId]);

  const commit = useCallback(
    async (vault: Vault) => {
      upsertVault(vault);
      queryClient.setQueryData(["vault", vault.id], vault);
      await db.saveVault(vault);
    },
    [upsertVault],
  );

  const lock = useCallback(() => {
    void api.logActivity(vaultId, 'vault_locked').catch(() => {
      /* offline or expired session — locking must still work */
    });
    clearSession(vaultId);
    setSessionToken(vaultId, null);
    navigate("/");
  }, [navigate, setSessionToken, vaultId]);

  const revokeAccess = useCallback(async () => {
    clearSession(vaultId);
    setSessionToken(vaultId, null);
    await clearOfflineVerifier(vaultId);
    await db.deleteVault(vaultId);
    removeVault(vaultId);
    removeKnownVault(vaultId);
    navigate("/");
  }, [navigate, removeKnownVault, removeVault, setSessionToken, vaultId]);

  const refresh = useCallback(async () => {
    // A manual sync must hit the network, not the persisted query cache.
    const refreshed = await api.getVaultBySession(vaultId);
    queryClient.setQueryData(["vault", vaultId], refreshed);
    await commit(refreshed);
  }, [commit, vaultId]);

  const updateVault = useCallback(
    async (vault: Vault) => {
      let saved: Vault;
      if (navigator.onLine) {
        saved = await api.saveVault(vaultId, vault);
      } else {
        saved = vault;
        await queueOperation("update", vaultId, vault);
      }
      await commit(saved);
    },
    [commit, vaultId],
  );

  const deleteVault = useCallback(async () => {
    if (navigator.onLine) {
      await api.deleteVault(vaultId);
    } else {
      await queueOperation("delete", vaultId, {});
    }
    clearSession(vaultId);
    setSessionToken(vaultId, null);
    await clearOfflineVerifier(vaultId);
    await db.deleteVault(vaultId);
    removeVault(vaultId);
    removeKnownVault(vaultId);
    queryClient.removeQueries({ queryKey: ["vault", vaultId] });
    navigate("/");
  }, [navigate, removeKnownVault, removeVault, setSessionToken, vaultId]);

  const clearAllMedia = useCallback(async () => {
    const current = currentVault();
    if (!current) return;

    let cleared: Vault;
    if (navigator.onLine) {
      cleared = await api.clearAllMedia(vaultId);
    } else {
      cleared = {
        ...current,
        media: [],
        trashCount: (current.trashCount ?? 0) + current.media.length,
      };
      await queueOperation("clear-media", vaultId, {});
    }
    await commit(cleared);
  }, [commit, currentVault, vaultId]);

  const removeMedia = useCallback(
    async (mediaIds: string[]) => {
      const current = currentVault();
      if (!current) return;

      let updated: Vault;
      if (navigator.onLine) {
        updated = await api.removeMedia(vaultId, mediaIds);
      } else {
        const removeSet = new Set(mediaIds);
        const removedCount = current.media.filter((item) => removeSet.has(item.id)).length;
        updated = {
          ...current,
          media: current.media.filter((item) => !removeSet.has(item.id)),
          trashCount: (current.trashCount ?? 0) + removedCount,
        };
        await queueOperation("delete-media", vaultId, { ids: mediaIds });
      }
      await commit(updated);
    },
    [commit, currentVault, vaultId],
  );

  const requireOnline = useCallback((message: string) => {
    if (!navigator.onLine) throw new Error(message);
  }, []);

  const createFolder = useCallback(
    async (name: string, parentFolderId: string | null = null) => {
      requireOnline("Connect to the internet to create folders.");
      const updated = await api.createFolder(vaultId, name, parentFolderId);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const renameFolder = useCallback(
    async (folderId: string, name: string) => {
      requireOnline("Connect to the internet to rename folders.");
      const updated = await api.renameFolder(vaultId, folderId, name);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const moveFolder = useCallback(
    async (folderId: string, parentFolderId: string | null) => {
      requireOnline("Connect to the internet to move folders.");
      const updated = await api.moveFolder(vaultId, folderId, parentFolderId);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const deleteFolder = useCallback(
    async (folderId: string) => {
      requireOnline("Connect to the internet to delete folders.");
      const updated = await api.deleteFolder(vaultId, folderId);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const moveMediaToFolder = useCallback(
    async (ids: string[], folderId: string | null) => {
      requireOnline("Connect to the internet to move media between folders.");
      const updated = await api.moveMediaToFolder(vaultId, ids, folderId);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const restoreTrash = useCallback(
    async (ids: string[]) => {
      requireOnline("Connect to the internet to restore items from Trash.");
      const updated = await api.restoreTrash(vaultId, ids);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const deleteTrashNow = useCallback(
    async (ids: string[]) => {
      requireOnline("Connect to the internet to permanently delete items.");
      const updated = await api.deleteTrashNow(vaultId, ids);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const clearTrash = useCallback(
    async () => {
      requireOnline("Connect to the internet to empty Trash.");
      const updated = await api.clearTrash(vaultId);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const setRecoveryEmail = useCallback(
    async (email: string | null) => {
      requireOnline("Connect to the internet to update the recovery email.");
      const updated = await api.setRecoveryEmail(vaultId, email);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const updateDestructionSchedule = useCallback(
    async (scheduledFor: string | null) => {
      requireOnline("Connect to the internet to update the destruction schedule.");
      const updated = await api.updateDestructionSchedule(vaultId, scheduledFor);
      await commit(updated);
      return updated;
    },
    [commit, requireOnline, vaultId],
  );

  const toggleStar = useCallback(
    async (mediaId: string) => {
      const current = currentVault();
      if (!current) return;

      let updated: Vault;
      if (navigator.onLine) {
        updated = await api.toggleStar(vaultId, mediaId);
      } else {
        updated = {
          ...current,
          media: current.media.map((item) =>
            item.id === mediaId ? { ...item, starred: !item.starred } : item,
          ),
        };
        await queueOperation("toggle-star", vaultId, { mediaId });
      }
      await commit(updated);
    },
    [commit, currentVault, vaultId],
  );

  const uploadMedia = useCallback(
    async (
      files: File[],
      onProgress?: (fileIndex: number, stage: UploadStage, progress: UploadProgress) => void,
      options?: { retryClientId?: string; originalQuality?: boolean; folderId?: string | null },
    ): Promise<{ failed: number; queued?: boolean; pending?: number }> => {
      if (uploadV2Enabled) {
        let commitChain: Promise<void> = Promise.resolve();
        const result = await uploadV2Files({
          vaultId,
          files,
          retryClientId: options?.retryClientId,
          originalQuality: options?.originalQuality,
          folderId: options?.folderId ?? null,
          onProgress,
          onFileComplete: (media) => {
            commitChain = commitChain.then(async () => {
              const current = currentVault();
              if (!current) return;
              if (current.media.some((item) => item.id === media.id)) return;
              await commit({ ...current, media: [media, ...current.media] });
            });
            return commitChain;
          },
        });

        await commitChain;

        if (result.failed.length > 0) {
          throw new Error(
            result.failed.length === 1
              ? result.failed[0].error.message
              : `${result.failed.length} of ${files.length} uploads failed`,
          );
        }

        return {
          failed: result.failed.length,
          queued: result.queued,
          pending: result.pending.length,
        };
      }

      if (!navigator.onLine) {
        await queueFilesForLaterUpload(vaultId, files, onProgress, options?.folderId ?? null);
        return { failed: 0, queued: true };
      }

      const result = await uploadFilesToCloudinary({
        files,
        vaultId,
        originalQuality: options?.originalQuality,
        folderId: options?.folderId ?? null,
        onProgress,
        onFileComplete: async (media) => {
          const updated = await api.addMediaToVault(vaultId, [media]);
          await commit(updated);
        },
      });

      if (result.failed.length > 0) {
        throw new Error(
          result.failed.length === 1
            ? result.failed[0].error.message
            : `${result.failed.length} of ${files.length} uploads failed`,
        );
      }

      return { failed: result.failed.length };
    },
    [commit, currentVault, vaultId],
  );

  return {
    lock,
    revokeAccess,
    refresh,
    updateVault,
    deleteVault,
    clearAllMedia,
    removeMedia,
    toggleStar,
    uploadMedia,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
    moveMediaToFolder,
    restoreTrash,
    deleteTrashNow,
    clearTrash,
    setRecoveryEmail,
    updateDestructionSchedule,
  };
}
