import { useCallback, useState } from 'react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { api } from '@/lib/api';
import { useToast } from '@/components/vault/Toast';
import type { Vault } from '@/components/vault-types';

/** Shared ZIP export logic used by the toolbar menu and the settings screen. */
export function useVaultExport(vault: Vault) {
  const [exporting, setExporting] = useState(false);
  const { showToast } = useToast();

  const exportVault = useCallback(async () => {
    if (!vault.media.length) {
      showToast('error', 'No media to export');
      return;
    }

    setExporting(true);
    try {
      const zip = new JSZip();

      // Create root folder for the vault export
      const vaultFolder = zip.folder(`${vault.name}-export`);
      if (!vaultFolder) throw new Error('Failed to create zip folder');

      // Collect all folders used by media items, preserving hierarchy
      const allFolders: { id: string; name: string; parent?: string }[] =
        (vault.folders || [])
          .map((f: { id: string; name: string; parent?: string }) => ({
            id: f.id || f.folderId,
            name: f.name || '',
            parent: f.parent,
          }))
          .filter((f) => f.name);

      // Build a map of folder ID -> folder info for path resolution
      const folderMap: Record<string, { name: string; parent?: string }> = {};
      for (const f of allFolders) {
        folderMap[f.id] = { name: f.name, parent: f.parent };
      }

      // Determine folder path for each media item
      const mediaWithUrls = vault.media.filter((m) => m.url);
      const folderPaths: Map<string, string> = new Map(); // clientId -> folderPath

      for (const media of mediaWithUrls) {
        let folderPath = "";
        if (media.folderId) {
          // Build path from folderId up to root
          const folderIds: string[] = [];
          let currentId = media.folderId;
          const visited = new Set();
          while (currentId && !visited.has(currentId)) {
            visited.add(currentId);
            folderIds.push(currentId);
            const folderInfo = folderMap[currentId];
            if (folderInfo && folderInfo.parent) {
              currentId = folderInfo.parent;
            } else {
              currentId = undefined;
            }
          }
          // folderIds are from leaf to root, reverse to get root to leaf
          folderPath = folderIds.reverse().join('/');
        }
        folderPaths.set(media.clientId || media.id, folderPath);
      }

      // Create folder structure in ZIP
      // We'll use a simple approach: add folders as needed when adding files
      // The folder paths will be used as prefixes in file names

      // Add files to ZIP with folder prefixes
      for (const media of mediaWithUrls) {
        try {
          const response = await fetch(media.url!);
          if (response.ok) {
            const blob = await response.blob();
            const ext = media.name.split('.').pop() || (media.type === 'image' ? 'jpg' : 'mp4');
            const filename = `${media.id}.${ext}`;

            // Determine the folder path for this file
            let targetFolder = vaultFolder;
            const folderPath = folderPaths.get(media.clientId || media.id) || '';

            if (folderPath) {
              // Navigate/create folder structure in ZIP
              const parts = folderPath.split('/');
              let current = vaultFolder;
              for (const part of parts) {
                if (!current.folders) current.folders = {};
                if (!current.folders[part]) {
                  current.folders[part] = zip.folder(part) || { file: () => {}, folder: () => current };
                }
                current = current.folders[part];
              }
              targetFolder = current;
            }

            if (targetFolder.file) {
              targetFolder.file(filename, blob);
            } else {
              // Fallback to root vault folder
              vaultFolder.file(filename, blob);
            }
          }
        } catch (err) {
          console.error(`Failed to download ${media.name}:`, err);
        }
      }

      // Generate and save the ZIP file
      const content = await zip.generateAsync({ type: 'blob' });
      const filename = `${vault.name.replace(/[^a-z0-9]/gi, '_')}-${Date.now()}.zip`;
      saveAs(content, filename);

      // Log the export activity
      void api.logActivity(vault.id, 'vault_exported', {
        count: mediaWithUrls.length,
        filename,
      }).catch(() => { /* logging must not affect the export */ });

      showToast('success', 'Export started');
    } catch (error) {
      console.error('Export failed:', error);
      showToast('error', 'Export failed');
    } finally {
      setExporting(false);
    }
  }, [vault, showToast]);

  return { exporting, exportVault };
}
