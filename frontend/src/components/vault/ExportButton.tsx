import { Archive, Loader2 } from 'lucide-react';
import { useVaultExport } from '@/hooks/useVaultExport';
import type { Vault } from './types';

interface ExportButtonProps {
  vault: Vault;
  className?: string;
}

/** Reusable "export all media as ZIP" button. */
export function ExportButton({ vault, className }: ExportButtonProps) {
  const { exporting, exportVault } = useVaultExport(vault);

  return (
    <button
      onClick={() => void exportVault()}
      disabled={exporting || !vault.media.length}
      className={
        className ??
        'w-full py-2.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed'
      }
    >
      {exporting ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
      <span>{exporting ? 'Exporting...' : 'Export all media as ZIP'}</span>
    </button>
  );
}
