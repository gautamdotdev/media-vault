import { useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  ChevronRight,
  Download,
  HardDriveDownload,
  Loader2,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useToast } from './Toast';
import { ExportButton } from './ExportButton';
import { CacheSettings } from './CacheSettings';
import { ConfirmDialog } from './ConfirmDialog';
import { DangerConfirmDialog } from './DangerConfirmDialog';
import { SecuritySettings } from './SecuritySettings';
import type { Vault } from './types';

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border border-vault-border bg-vault-surface">
      <div className="flex items-start gap-3 border-b border-vault-border px-4 py-3.5">
        <div className="mt-0.5 text-vault-muted">{icon}</div>
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-vault-text">{title}</h2>
          {description && (
            <p className="mt-0.5 text-[10px] leading-relaxed text-vault-muted">{description}</p>
          )}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function VaultSettingsView({
  vault,
  onUpdate,
  onClose,
  onOpenLogs,
  onOpenArchive,
  onDeleteAll,
  onDestroyVault,
  onRevokeAccess,
}: {
  vault: Vault;
  onUpdate: (v: Vault) => Promise<void> | void;
  onClose: () => void;
  onOpenLogs: (category?: 'security' | 'all') => void;
  onOpenArchive: () => void;
  onDeleteAll: () => Promise<void> | void;
  onDestroyVault: () => Promise<void> | void;
  onRevokeAccess: () => void;
}) {
  const [name, setName] = useState(vault.name);
  const [description, setDescription] = useState(vault.description ?? '');
  const [saving, setSaving] = useState(false);
  const [showDanger, setShowDanger] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDestroy, setConfirmDestroy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const { showToast } = useToast();

  const detailsChanged =
    name.trim() !== vault.name || description.trim() !== (vault.description ?? '');

  const saveDetails = async () => {
    if (!detailsChanged || saving) return;
    setSaving(true);
    try {
      await onUpdate({ ...vault, name: name.trim(), description: description.trim() });
      showToast('success', 'Vault details saved');
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Could not save vault details');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-vault-bg">
      <div className="flex h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-4">
        <button
          onClick={onClose}
          aria-label="Back to vault"
          className="flex h-9 w-9 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-vault-text">Vault settings</p>
          <p className="truncate text-[10px] text-vault-muted">{vault.name}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-16 pt-5">
        <div className="mx-auto max-w-2xl space-y-4">
          <Section
            icon={<Save size={15} />}
            title="Vault details"
            description="The name and description are only shown to you."
          >
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
                  Vault name
                </label>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={80}
                  className="w-full border border-vault-border bg-vault-bg px-3 py-2.5 text-sm text-vault-text outline-none transition-colors focus:border-vault-muted"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
                  Description <span className="normal-case text-vault-muted/60">(optional)</span>
                </label>
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={500}
                  rows={2}
                  className="w-full resize-none border border-vault-border bg-vault-bg px-3 py-2.5 text-sm text-vault-text outline-none transition-colors focus:border-vault-muted"
                />
              </div>
              <button
                onClick={() => void saveDetails()}
                disabled={!detailsChanged || saving}
                className="flex w-full items-center justify-center gap-2 bg-vault-accent py-2.5 text-xs font-semibold text-vault-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </Section>

          <Section
            icon={<ShieldAlert size={15} />}
            title="Security"
            description="Biometric unlock, registered devices, and recovery codes."
          >
            <SecuritySettings
              vault={vault}
              onVaultChange={(updated) => { void onUpdate(updated); }}
            />
          </Section>

          <Section
            icon={<Activity size={15} />}
            title="Activity & login history"
            description="Review sign-ins, devices, sharing changes, and destructive actions."
          >
            <div className="space-y-2">
              <button
                onClick={() => onOpenLogs('security')}
                className="flex w-full items-center justify-between gap-3 border border-vault-border bg-vault-bg px-3 py-3 text-left transition-colors hover:bg-vault-elevated"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-text">
                    <ShieldCheck size={15} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-vault-text">View login history</p>
                    <p className="truncate text-[10px] text-vault-muted">
                      Who signed in, when, from where, and on which device
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="flex-shrink-0 text-vault-muted" />
              </button>

              <button
                onClick={() => onOpenLogs('all')}
                className="flex w-full items-center justify-between gap-3 border border-vault-border bg-vault-bg px-3 py-3 text-left transition-colors hover:bg-vault-elevated"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-text">
                    <Activity size={15} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-vault-text">View all activity</p>
                    <p className="truncate text-[10px] text-vault-muted">
                      Sharing, uploads, exports, settings, and deletions
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="flex-shrink-0 text-vault-muted" />
              </button>
            </div>
          </Section>

          <Section
            icon={<Smartphone size={15} />}
            title="Access management"
            description="Control this vault on this device."
          >
            <button
              onClick={() => setConfirmRevoke(true)}
              className="w-full border border-vault-border py-2.5 text-xs text-vault-text transition-colors hover:bg-vault-elevated"
            >
              Remove from this device
            </button>
            <p className="mt-2 text-[10px] leading-relaxed text-vault-muted">
              The vault stays on the server and can be opened again with its Vault ID and password.
            </p>
          </Section>

          <Section
            icon={<Download size={15} />}
            title="Export"
            description="Download every item in this vault as a ZIP archive."
          >
            <ExportButton vault={vault} />
            <p className="mt-2 text-[10px] leading-relaxed text-vault-muted">
              Exports are recorded in the activity log.
            </p>
          </Section>

          <Section
            icon={<HardDriveDownload size={15} />}
            title="App & cache"
            description="Refresh the installed app or clear cached thumbnails and old build files."
          >
            <CacheSettings />
          </Section>

          <Section
            icon={<Archive size={15} />}
            title="Backup archive"
            description="Deleted media is preserved in an administrator-only archive."
          >
            <button
              onClick={onOpenArchive}
              className="flex w-full items-center justify-between gap-3 border border-vault-border bg-vault-bg px-3 py-3 text-left transition-colors hover:bg-vault-elevated"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-vault-text">Open backup archive</p>
                <p className="truncate text-[10px] text-vault-muted">
                  Request time-limited access to view or download archived media
                </p>
              </div>
              <ChevronRight size={16} className="flex-shrink-0 text-vault-muted" />
            </button>
          </Section>

          <section className="border border-vault-danger/25 bg-vault-danger/[0.03]">
            <button
              onClick={() => setShowDanger((current) => !current)}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left"
            >
              <div>
                <h2 className="text-xs font-semibold text-vault-danger">Danger zone</h2>
                <p className="mt-0.5 text-[10px] text-vault-muted">
                  Media is moved to the secure archive, never destroyed.
                </p>
              </div>
              <ChevronRight
                size={16}
                className={`text-vault-danger transition-transform ${showDanger ? 'rotate-90' : ''}`}
              />
            </button>
            {showDanger && (
              <div className="space-y-3 border-t border-vault-danger/20 px-4 py-4">
                <div className="flex items-start justify-between gap-3 border border-vault-border bg-vault-bg p-3">
                  <div>
                    <p className="text-xs font-medium text-vault-text">Archive all media</p>
                    <p className="mt-0.5 text-[10px] text-vault-muted">
                      Moves all {vault.media.length} item(s) to the backup archive. The vault itself stays.
                    </p>
                  </div>
                  <button
                    onClick={() => setConfirmClearAll(true)}
                    disabled={vault.media.length === 0}
                    className="flex-shrink-0 border border-vault-danger/30 px-3 py-1.5 text-[10px] font-medium text-vault-danger transition-colors hover:bg-vault-danger/10 disabled:opacity-30"
                  >
                    Archive
                  </button>
                </div>
                <div className="flex items-start justify-between gap-3 border border-vault-danger/25 bg-vault-danger/5 p-3">
                  <div>
                    <p className="text-xs font-medium text-vault-text">Destroy vault</p>
                    <p className="mt-0.5 text-[10px] text-vault-muted">
                      Removes the vault and its share link. Its media stays in the secure archive.
                    </p>
                  </div>
                  <button
                    onClick={() => setConfirmDestroy(true)}
                    className="flex-shrink-0 bg-vault-danger px-3 py-1.5 text-[10px] font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Destroy
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRevoke}
        onOpenChange={setConfirmRevoke}
        title="Remove from this device?"
        description="The vault will be removed from this device's local storage. It will NOT be deleted from the server, and you can open it again with its Vault ID and password."
        confirmLabel="Remove from device"
        onConfirm={onRevokeAccess}
      />

      <DangerConfirmDialog
        open={confirmClearAll}
        onOpenChange={setConfirmClearAll}
        title={`Move all ${vault.media.length} media item(s) to the archive?`}
        description="Every file leaves this vault and is preserved in the administrator-only backup archive. The vault and its settings remain."
        consequences={[
          `${vault.media.length} media file(s) will leave this vault`,
          'The original Cloudinary assets are preserved, not destroyed',
          'Selected-only share links will become empty',
          'Restoring items requires an administrator-approved backup request',
        ]}
        phrase="ARCHIVE ALL"
        confirmLabel="Archive all media"
        onConfirm={async () => {
          await onDeleteAll();
          setConfirmClearAll(false);
          showToast('success', 'All media moved to the archive');
        }}
      />

      <DangerConfirmDialog
        open={confirmDestroy}
        onOpenChange={setConfirmDestroy}
        title={`Destroy “${vault.name}” forever?`}
        description="The vault, configured security settings, and public share link will be permanently removed. Its media is moved to the secure archive first."
        consequences={[
          `The vault “${vault.name}” will be removed from the server`,
          `${vault.media.length} media file(s) will be preserved in the secure archive`,
          'The public share link will stop working immediately',
          'You will not be able to unlock this vault again',
        ]}
        phrase="DESTROY VAULT"
        confirmLabel="Destroy vault forever"
        onConfirm={async () => {
          await onDestroyVault();
          setConfirmDestroy(false);
        }}
      />
    </div>
  );
}
