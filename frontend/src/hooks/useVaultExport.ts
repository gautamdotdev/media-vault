import { useCallback, useState } from 'react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { api } from '@/lib/api';
import { useToast } from '@/components/vault/Toast';
import type { Vault } from '@/components/vault/types';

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
      const mediaFolder = zip.folder(`${vault.name}-export`);
      if (!mediaFolder) throw new Error('Failed to create zip folder');

      const mediaWithUrls = vault.media.filter((m) => m.url);
      for (const media of mediaWithUrls) {
        try {
          const response = await fetch(media.url!);
          if (response.ok) {
            const blob = await response.blob();
            const ext = media.name.split('.').pop() || (media.type === 'image' ? 'jpg' : 'mp4');
            mediaFolder.file(`${media.id}.${ext}`, blob);
          }
        } catch (err) {
          console.error(`Failed to download ${media.name}:`, err);
        }
      }

      const content = await zip.generateAsync({ type: 'blob' });
      const filename = `${vault.name.replace(/[^a-z0-9]/gi, '_')}-${Date.now()}.zip`;
      saveAs(content, filename);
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
