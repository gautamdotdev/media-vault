import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useToast } from './Toast';
import { ExportButton } from './ExportButton';
import { ConfirmDialog } from './ConfirmDialog';
import { SecuritySettings } from './SecuritySettings';
import type { Vault } from './types';

export function VaultSettingsView({ vault, onUpdate, onClose, onDeleteAll, onDestroyVault, onRevokeAccess }: {
  vault: Vault;
  onUpdate: (v: Vault) => Promise<void> | void;
  onClose: () => void;
  onDeleteAll: () => Promise<void> | void;
  onDestroyVault: () => Promise<void> | void;
  onRevokeAccess: () => void;
}) {
  const [name, setName] = useState(vault.name);
  const [confirmDelete, setConfirmDelete] = useState('');
  const [showDanger, setShowDanger] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDestroy, setConfirmDestroy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const { showToast } = useToast();

  return (
    <div className="flex flex-col h-screen bg-vault-bg">
      <div className="flex items-center gap-3 px-4 h-14 border-b border-vault-border">
        <button onClick={onClose} className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
          <ArrowLeft size={20} />
        </button>
        <span className="text-sm font-medium text-vault-text">Settings</span>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pt-6 pb-8">
        <div className="max-w-sm mx-auto space-y-5">
          <div>
            <label className="text-xs font-medium text-vault-muted mb-1.5 block uppercase tracking-wider">Vault name</label>
            <input value={name} onChange={e => setName(e.target.value)} className="w-full px-3 py-2.5 bg-vault-surface border border-vault-border text-vault-text text-sm focus:border-vault-muted focus:outline-none transition-colors" />
          </div>
          <button onClick={() => { void onUpdate({ ...vault, name }); showToast('success', 'Saved'); onClose(); }} className="w-full py-2.5 bg-vault-accent text-vault-bg text-sm font-medium hover:opacity-90 transition-opacity">
            Save
          </button>

          <SecuritySettings
            vault={vault}
            onVaultChange={(updated) => { void onUpdate(updated); }}
          />

          <div className="pt-4 border-t border-vault-border">
            <label className="text-xs font-medium text-vault-muted mb-1.5 block uppercase tracking-wider">Access management</label>
            <button onClick={() => setConfirmRevoke(true)} className="w-full py-2.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors">
              Remove from this device
            </button>
            <p className="text-[10px] text-vault-muted mt-2">This will remove the vault from your local storage. You will need the Vault ID and password to access it again.</p>
          </div>

          <div className="pt-4 border-t border-vault-border">
            <label className="text-xs font-medium text-vault-muted mb-1.5 block uppercase tracking-wider">Export</label>
            <ExportButton vault={vault} />
            <p className="text-[10px] text-vault-muted mt-2">Download all media in this vault as a ZIP file.</p>
          </div>

          <div className="pt-4 border-t border-vault-border">
            <button onClick={() => setShowDanger(!showDanger)} className="text-xs text-vault-muted hover:text-vault-danger transition-colors">
              {showDanger ? 'Hide danger zone' : 'Show danger zone'}
            </button>
            {showDanger && (
              <div className="mt-4 space-y-3">
                <button onClick={() => setConfirmClearAll(true)} className="w-full py-2.5 border border-vault-danger/20 text-vault-danger text-xs hover:bg-vault-danger/5 transition-colors">
                  Clear all media
                </button>
                <div>
                  <p className="text-xs text-vault-muted mb-1.5">Type DELETE to destroy vault</p>
                  <input value={confirmDelete} onChange={e => setConfirmDelete(e.target.value)} className="w-full px-3 py-2.5 bg-vault-surface border border-vault-border text-vault-text text-sm focus:outline-none" placeholder="DELETE" />
                  <button disabled={confirmDelete !== 'DELETE'} onClick={() => setConfirmDestroy(true)} className="w-full mt-2 py-2.5 bg-vault-danger text-white text-xs font-medium disabled:opacity-20 hover:opacity-90 transition-opacity">
                    Destroy vault
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRevoke}
        onOpenChange={setConfirmRevoke}
        title="Remove from device?"
        description="The vault will be removed from your local history, but it will NOT be deleted from the server. You can re-access it anytime with its ID and password."
        confirmLabel="Remove Access"
        onConfirm={() => { onRevokeAccess(); }}
      />

      <ConfirmDialog
        open={confirmClearAll}
        onOpenChange={setConfirmClearAll}
        title="Clear all media?"
        description="All media in this vault will be permanently removed. This cannot be undone."
        confirmLabel="Clear all"
        onConfirm={() => { void onDeleteAll(); setConfirmClearAll(false); onClose(); }}
      />
      <ConfirmDialog
        open={confirmDestroy}
        onOpenChange={setConfirmDestroy}
        title="Destroy this vault?"
        description="This vault and all its contents will be permanently destroyed. This cannot be undone."
        confirmLabel="Destroy"
        onConfirm={() => { setConfirmDestroy(false); void onDestroyVault(); }}
      />
    </div>
  );
}
