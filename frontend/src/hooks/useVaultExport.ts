import { useCallback, useState } from 'react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { api } from '@/lib/api';
import { useToast } from '@/components/vault/Toast';
import { absoluteMediaUrl } from '@/components/vault/mediaUrls';
import { getFolderPath, type Vault } from '@/components/vault/types';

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

      const folderNames = new Map(
        (vault.folders ?? []).map((folder) => [
          folder.folderId,
          getFolderPath(folder, vault.folders ?? [])
            .split(" / ")
            .map((segment) => segment.replace(/[\\/]/g, "_"))
            .join("/"),
        ]),
      );
      const mediaWithUrls = vault.media.filter((media) => media.url);

      for (const media of mediaWithUrls) {
        try {
          if (!media.url) continue;
          const response = await fetch(absoluteMediaUrl(media.url));
          if (!response.ok) throw new Error(`Media download failed (${response.status})`);
          const blob = await response.blob();
          const ext = media.name.split('.').pop() || (media.type === 'image' ? 'jpg' : 'mp4');
          const filename = `${media.id}.${ext}`;
          const folderName = media.folderId ? folderNames.get(media.folderId) : undefined;
          vaultFolder.file(folderName ? `${folderName}/${filename}` : filename, blob);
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
