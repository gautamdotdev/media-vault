import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRightLeft,
  ChevronRight,
  Clock,
  Download,
  Folder,
  HardDriveDownload,
  Loader2,
  Mail,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useToast } from './Toast';
import { ExportButton } from './ExportButton';
import { CacheSettings } from './CacheSettings';
import { ConfirmDialog } from './ConfirmDialog';
import { DangerConfirmDialog } from './DangerConfirmDialog';
import { SecuritySettings } from './SecuritySettings';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useVaultActions } from '@/hooks/useVaultActions';
import {
  SettingsCategoryRow,
  SettingsGroup,
  SettingsRow,
  SettingsSearch,
  SettingsSubScreen,
  type SettingsCategory,
} from './settings/SettingsPrimitives';
import { getFolderDescendantIds, getFolderPath, type Vault } from './types';

const SECTION_IDS = [
  'details',
  'security',
  'recovery',
  'activity',
  'access',
  'export',
  'storage',
  'folders',
  'archive',
  'danger',
] as const;

type SectionId = (typeof SECTION_IDS)[number];

const SEARCH_INDEX: Array<{ section: SectionId; label: string; anchor?: string; keywords: string }> = [
  { section: 'details', label: 'Vault name', anchor: 'vault-name', keywords: 'rename title identity' },
  { section: 'details', label: 'Description', anchor: 'vault-description', keywords: 'notes about' },
  { section: 'security', label: 'Biometric unlock', keywords: 'fingerprint face passkey' },
  { section: 'security', label: 'Recovery codes', keywords: 'backup codes restore' },
  { section: 'security', label: 'Registered devices', keywords: 'passkey remove device' },
  { section: 'recovery', label: 'Recovery email', anchor: 'recovery-email', keywords: 'forgot password email restore' },
  { section: 'recovery', label: 'Scheduled destruction', anchor: 'destruction-schedule', keywords: 'destroy delete timer deadline' },
  { section: 'activity', label: 'Login history', anchor: 'login-history', keywords: 'sign in sessions devices' },
  { section: 'activity', label: 'All activity', anchor: 'all-activity', keywords: 'log audit sharing changes' },
  { section: 'access', label: 'Remove from this device', anchor: 'remove-device', keywords: 'logout sign out local' },
  { section: 'export', label: 'Export vault', anchor: 'export', keywords: 'download zip backup' },
  { section: 'storage', label: 'Cached media', anchor: 'cache', keywords: 'storage clear app cache refresh' },
  { section: 'folders', label: 'Folders', anchor: 'folders', keywords: 'create rename move delete organize directory' },
  { section: 'archive', label: 'Trash', anchor: 'trash', keywords: 'deleted restore recover bin' },
  { section: 'danger', label: 'Move all media to Trash', anchor: 'trash-all', keywords: 'clear empty remove delete' },
  { section: 'danger', label: 'Destroy vault', anchor: 'destroy-vault', keywords: 'delete permanent remove' },
];

function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isSection(value: string | null): value is SectionId {
  return value !== null && (SECTION_IDS as readonly string[]).includes(value);
}

export function VaultSettingsView({
  vault,
  onUpdate,
  onClose,
  onOpenLogs,
  onOpenTrash,
  onDeleteAll,
  onDestroyVault,
  onRevokeAccess,
}: {
  vault: Vault;
  onUpdate: (v: Vault) => Promise<void> | void;
  onClose: () => void;
  onOpenLogs: (category?: 'security' | 'all') => void;
  onOpenTrash: () => void;
  onDeleteAll: () => Promise<void> | void;
  onDestroyVault: () => Promise<void> | void;
  onRevokeAccess: () => void;
}) {
  const [name, setName] = useState(vault.name);
  const [description, setDescription] = useState(vault.description ?? '');
  const [saving, setSaving] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDestroy, setConfirmDestroy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [search, setSearch] = useState('');
  const [recoveryEmail, setRecoveryEmailInput] = useState(vault.recoveryEmail ?? '');
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [scheduledInput, setScheduledInput] = useState(toDateTimeLocal(vault.scheduledDestroyAt));
  const [savingSchedule, setSavingSchedule] = useState(false);
  const {
    setRecoveryEmail,
    updateDestructionSchedule,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
  } = useVaultActions(vault.id);
  const [folderName, setFolderName] = useState('');
  const [folderBusy, setFolderBusy] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveParentId, setMoveParentId] = useState('');
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const params = new URLSearchParams(location.search);
  const sectionParam = params.get('section');
  const activeSection: SectionId | null = isSection(sectionParam)
    ? sectionParam
    : isDesktop
      ? 'details'
      : null;
  const focusAnchor = params.get('focus');
  const restored = useRef(false);

  const detailsChanged =
    name.trim() !== vault.name || description.trim() !== (vault.description ?? '');

  const storageKey = `mv:settings-section:${vault.id}`;

  // Reopen the last section during this session, but only on the first mount
  // so pressing Back from a sub-screen always lands on the settings home.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (sectionParam) {
      sessionStorage.setItem(storageKey, sectionParam);
      return;
    }
    try {
      const stored = sessionStorage.getItem(storageKey);
      if (isSection(stored)) {
        navigate(`${location.pathname}?section=${stored}`, { replace: true });
      }
    } catch {
      /* sessionStorage can be unavailable in private modes. */
    }
    // Intentionally mount-only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isSection(sectionParam)) {
      try {
        sessionStorage.setItem(storageKey, sectionParam);
      } catch {
        /* ignore */
      }
    }
  }, [sectionParam, storageKey]);

  useEffect(() => {
    setRecoveryEmailInput(vault.recoveryEmail ?? '');
  }, [vault.recoveryEmail]);

  useEffect(() => {
    setScheduledInput(toDateTimeLocal(vault.scheduledDestroyAt));
  }, [vault.scheduledDestroyAt]);

  // Jump to a setting chosen from search results.
  useEffect(() => {
    if (!activeSection || !focusAnchor) return;
    const timer = window.setTimeout(() => {
      const element = document.querySelector<HTMLElement>(
        `[data-setting="${focusAnchor}"]`,
      );
      if (!element) return;
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const control = element.querySelector<HTMLElement>('button, input, textarea, select');
      (control ?? element).focus({ preventScroll: true });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeSection, focusAnchor]);

  const categories: SettingsCategory[] = useMemo(
    () => [
      {
        id: 'details',
        label: 'Vault details',
        summary: vault.name,
        icon: <Save size={18} />,
      },
      {
        id: 'security',
        label: 'Security',
        summary: vault.security?.biometricRequired
          ? 'Biometric unlock is on'
          : 'Password, biometrics and recovery',
        icon: <ShieldAlert size={18} />,
      },
      {
        id: 'recovery',
        label: 'Recovery & destruction',
        summary: 'Recovery email and timed vault destruction',
        icon: <Mail size={18} />,
      },
      {
        id: 'activity',
        label: 'Activity & history',
        summary: 'Sign-ins, sharing and destructive actions',
        icon: <Activity size={18} />,
      },
      {
        id: 'access',
        label: 'Access & devices',
        summary: 'Control this vault on this device',
        icon: <Smartphone size={18} />,
      },
      {
        id: 'export',
        label: 'Export',
        summary: 'Download every item as a ZIP archive',
        icon: <Download size={18} />,
      },
      {
        id: 'storage',
        label: 'App & cache',
        summary: 'Cached media and installed app',
        icon: <HardDriveDownload size={18} />,
      },
      {
        id: 'folders',
        label: 'Folders',
        summary: vault.folders?.length
          ? `${vault.folders.length} folder(s) in this vault`
          : 'Create and organize folders',
        icon: <Folder size={18} />,
      },
      {
        id: 'archive',
        label: 'Trash',
        summary: vault.trashCount
          ? `${vault.trashCount} item(s) recoverable for 30 days`
          : 'Restore or permanently delete deleted media',
        icon: <Trash2 size={18} />,
      },
      {
        id: 'danger',
        label: 'Danger zone',
        summary: 'Move all media to Trash or destroy this vault',
        icon: <ShieldAlert size={18} />,
        danger: true,
      },
    ],
    [vault.name, vault.security?.biometricRequired, vault.trashCount, vault.folders],
  );

  const categoryById = useMemo(() => {
    const map = new Map<string, SettingsCategory>();
    categories.forEach((category) => map.set(category.id, category));
    return map;
  }, [categories]);

  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return SEARCH_INDEX.filter((entry) =>
      `${entry.label} ${entry.keywords}`.toLowerCase().includes(query),
    );
  }, [search]);

  const openSection = (id: string, anchor?: string) => {
    const next = new URLSearchParams();
    next.set('section', id);
    if (anchor) next.set('focus', anchor);
    navigate(`${location.pathname}?${next.toString()}`);
    setSearch('');
  };

  const closeSection = () => {
    navigate(location.pathname, { replace: true });
  };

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

  const recoveryEmailChanged =
    recoveryEmail.trim().toLowerCase() !== (vault.recoveryEmail ?? '').toLowerCase();

  const saveRecoveryEmail = async () => {
    if (!recoveryEmailChanged || savingRecovery) return;
    setSavingRecovery(true);
    try {
      await setRecoveryEmail(recoveryEmail.trim() || null);
      showToast('success', recoveryEmail.trim() ? 'Recovery email saved' : 'Recovery email removed');
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Could not update recovery email');
    } finally {
      setSavingRecovery(false);
    }
  };

  const scheduledValue = scheduledInput ? new Date(scheduledInput) : null;
  const scheduledIso =
    scheduledValue && !Number.isNaN(scheduledValue.getTime()) ? scheduledValue.toISOString() : null;
  const currentScheduledIso = vault.scheduledDestroyAt
    ? new Date(vault.scheduledDestroyAt).toISOString()
    : null;
  const scheduleChanged = scheduledIso !== currentScheduledIso;

  const saveSchedule = async (value: string | null) => {
    if (savingSchedule) return;
    setSavingSchedule(true);
    try {
      await updateDestructionSchedule(value);
      showToast(
        'success',
        value ? 'Vault destruction scheduled' : 'Scheduled destruction cancelled',
      );
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Could not update schedule');
    } finally {
      setSavingSchedule(false);
    }
  };

  const sectionContent = (id: SectionId) => {
    switch (id) {
      case 'details':
        return (
          <SettingsGroup
            title="Identity"
            description="The name and description are only shown to you."
          >
            <div className="space-y-4 p-4">
              <div>
                <label
                  htmlFor="vault-name"
                  className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-vault-muted"
                >
                  Vault name
                </label>
                <input
                  id="vault-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={80}
                  data-setting="vault-name"
                  className="min-h-11 w-full border border-vault-border bg-vault-bg px-3 text-sm text-vault-text outline-none transition-colors focus:border-vault-muted"
                />
              </div>
              <div>
                <label
                  htmlFor="vault-description"
                  className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-vault-muted"
                >
                  Description <span className="normal-case text-vault-muted/60">(optional)</span>
                </label>
                <textarea
                  id="vault-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={500}
                  rows={3}
                  data-setting="vault-description"
                  className="w-full resize-none border border-vault-border bg-vault-bg px-3 py-3 text-sm text-vault-text outline-none transition-colors focus:border-vault-muted"
                />
              </div>
              <button
                onClick={() => void saveDetails()}
                disabled={!detailsChanged || saving}
                className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-4 text-xs font-semibold text-vault-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </SettingsGroup>
        );

      case 'security':
        return (
          <SettingsGroup
            title="Protection"
            description="Biometric unlock, registered devices and recovery codes."
          >
            <div className="p-4">
              <SecuritySettings
                vault={vault}
                onVaultChange={(updated) => { void onUpdate(updated); }}
              />
            </div>
          </SettingsGroup>
        );

      case 'recovery':
        return (
          <div className="space-y-4">
            <SettingsGroup
              title="Recovery email"
              description="Use this email to receive a recovery code if you forget your vault password."
            >
              <div className="space-y-4 p-4" data-setting="recovery-email">
                <div>
                  <label
                    htmlFor="vault-recovery-email"
                    className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-vault-muted"
                  >
                    Recovery email
                  </label>
                  <input
                    id="vault-recovery-email"
                    type="email"
                    value={recoveryEmail}
                    onChange={(event) => setRecoveryEmailInput(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="min-h-11 w-full border border-vault-border bg-vault-bg px-3 text-sm text-vault-text outline-none transition-colors focus:border-vault-muted"
                  />
                  <p className="mt-2 text-[10px] leading-relaxed text-vault-muted">
                    The recovery code is sent by email and expires after a short time. Changing or
                    removing the email invalidates any outstanding code.
                  </p>
                </div>
                <div className="flex gap-2">
                  {vault.recoveryEmail && (
                    <button
                      onClick={() => setRecoveryEmailInput('')}
                      disabled={savingRecovery || !vault.recoveryEmail}
                      className="min-h-11 border border-vault-border px-3 text-xs text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
                    >
                      Remove
                    </button>
                  )}
                  <button
                    onClick={() => void saveRecoveryEmail()}
                    disabled={!recoveryEmailChanged || savingRecovery}
                    className="flex min-h-11 flex-1 items-center justify-center gap-2 bg-vault-accent px-4 text-xs font-semibold text-vault-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {savingRecovery ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                    {savingRecovery ? 'Saving…' : 'Save recovery email'}
                  </button>
                </div>
              </div>
            </SettingsGroup>

            <SettingsGroup
              title="Scheduled destruction"
              description="Choose when this vault and everything in it should be destroyed automatically. You can cancel the schedule at any time before it runs."
            >
              <div className="space-y-4 p-4" data-setting="destruction-schedule">
                <div className="flex items-start gap-3 border border-vault-border bg-vault-bg p-3">
                  <Clock size={16} className="mt-0.5 flex-shrink-0 text-vault-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-vault-text">
                      {vault.scheduledDestroyAt
                        ? `Scheduled for ${formatDateTime(vault.scheduledDestroyAt)}`
                        : 'No destruction scheduled'}
                    </p>
                    <p className="mt-1 text-[10px] leading-relaxed text-vault-muted">
                      {vault.scheduledDestroyAt
                        ? 'When the scheduled time arrives, the vault is destroyed and its share link stops working.'
                        : 'The vault stays active until you schedule a destruction time.'}
                    </p>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="vault-destruction-time"
                    className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-vault-muted"
                  >
                    Destruction date and time
                  </label>
                  <input
                    id="vault-destruction-time"
                    type="datetime-local"
                    value={scheduledInput}
                    min={toDateTimeLocal(new Date().toISOString())}
                    onChange={(event) => setScheduledInput(event.target.value)}
                    className="min-h-11 w-full border border-vault-border bg-vault-bg px-3 text-sm text-vault-text outline-none transition-colors focus:border-vault-muted"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void saveSchedule(scheduledIso)}
                    disabled={!scheduleChanged || !scheduledIso || savingSchedule}
                    className="flex min-h-11 flex-1 items-center justify-center gap-2 bg-vault-accent px-4 text-xs font-semibold text-vault-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {savingSchedule ? <Loader2 size={13} className="animate-spin" /> : <Clock size={13} />}
                    {savingSchedule
                      ? 'Saving…'
                      : vault.scheduledDestroyAt
                        ? 'Update schedule'
                        : 'Schedule destruction'}
                  </button>
                  {vault.scheduledDestroyAt && (
                    <button
                      onClick={() => void saveSchedule(null)}
                      disabled={savingSchedule}
                      className="min-h-11 border border-vault-danger/30 px-3 text-xs font-medium text-vault-danger transition-colors hover:bg-vault-danger/10 disabled:opacity-40"
                    >
                      Cancel schedule
                    </button>
                  )}
                </div>
              </div>
            </SettingsGroup>
          </div>
        );

      case 'activity':
        return (
          <SettingsGroup
            title="Activity"
            description="Review sign-ins, devices, sharing changes and destructive actions."
          >
            <SettingsRow
              anchor="login-history"
              icon={<ShieldCheck size={18} />}
              title="View login history"
              summary="Who signed in, when, from where, and on which device"
              onClick={() => onOpenLogs('security')}
            />
            <SettingsRow
              anchor="all-activity"
              icon={<Activity size={18} />}
              title="View all activity"
              summary="Sharing, uploads, exports, settings and deletions"
              onClick={() => onOpenLogs('all')}
            />
          </SettingsGroup>
        );

      case 'access':
        return (
          <SettingsGroup
            title="This device"
            description="The vault stays on the server and can be opened again with its Vault ID and password."
          >
            <SettingsRow
              anchor="remove-device"
              icon={<Smartphone size={18} />}
              title="Remove from this device"
              summary="Clears this device's local access. The vault itself is not deleted."
              onClick={() => setConfirmRevoke(true)}
            />
          </SettingsGroup>
        );

      case 'export':
        return (
          <SettingsGroup
            title="Export"
            description="Download every item in this vault as a ZIP archive. Exports are recorded in the activity log."
          >
            <div className="p-4" data-setting="export">
              <ExportButton vault={vault} />
            </div>
          </SettingsGroup>
        );

      case 'storage':
        return (
          <SettingsGroup
            title="App & cache"
            description="Refresh the installed app or clear cached thumbnails and old build files."
          >
            <div className="p-4" data-setting="cache">
              <CacheSettings />
            </div>
          </SettingsGroup>
        );

      case 'folders':
        return (
          <SettingsGroup
            title="Folders"
            description="Manage folders within this vault. Drag media onto a folder in the vault to move it."
          >
            <div className="space-y-3 p-4" data-setting="folders">
              <p className="text-xs text-vault-muted">
                {vault.folders?.length ? vault.folders.length : 0} folder(s)
              </p>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = folderName.trim();
                  if (!name || folderBusy) return;
                  setFolderBusy('create');
                  void createFolder(name)
                    .then(() => {
                      setFolderName('');
                      showToast('success', `Folder “${name}” created`);
                    })
                    .catch((error: unknown) => {
                      showToast('error', error instanceof Error ? error.message : 'Could not create folder');
                    })
                    .finally(() => setFolderBusy(null));
                }}
              >
                <input
                  value={folderName}
                  onChange={(event) => setFolderName(event.target.value)}
                  placeholder="New folder name"
                  aria-label="New folder name"
                  className="min-h-11 min-w-0 flex-1 border border-vault-border bg-vault-elevated px-3 text-sm text-vault-text placeholder:text-vault-muted/60 focus:border-vault-muted focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!folderName.trim() || folderBusy !== null}
                  className="min-h-11 flex-shrink-0 bg-vault-accent px-3 text-xs font-medium text-vault-bg transition-opacity hover:opacity-90 disabled:opacity-30"
                >
                  {folderBusy === 'create' ? 'Adding…' : 'Add folder'}
                </button>
              </form>
              {(vault.folders ?? []).length === 0 ? (
                <p className="text-xs text-vault-muted">No folders yet.</p>
              ) : (
                <ul className="divide-y divide-vault-border border border-vault-border">
                  {(vault.folders ?? []).map((folder) => {
                    const renaming = renamingId === folder.folderId;
                    const moving = movingId === folder.folderId;
                    const folders = vault.folders ?? [];
                    const excludedIds = getFolderDescendantIds(folder.folderId, folders);
                    return (
                      <li key={folder.folderId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                        {renaming ? (
                          <input
                            value={renameValue}
                            onChange={(event) => setRenameValue(event.target.value)}
                            aria-label={`Rename ${getFolderPath(folder, vault.folders ?? [])}`}
                            className="min-h-11 min-w-0 flex-1 border border-vault-border bg-vault-elevated px-2 text-sm text-vault-text focus:outline-none"
                          />
                        ) : (
                          <p className="min-w-0 flex-1 truncate text-sm text-vault-text">
                            {getFolderPath(folder, folders)}
                          </p>
                        )}
                        {moving ? (
                          <>
                            <label className="sr-only" htmlFor={`move-folder-${folder.folderId}`}>
                              Move {getFolderPath(folder, folders)} into
                            </label>
                            <select
                              id={`move-folder-${folder.folderId}`}
                              value={moveParentId}
                              onChange={(event) => setMoveParentId(event.target.value)}
                              className="min-h-11 min-w-0 flex-1 border border-vault-border bg-vault-elevated px-2 text-xs text-vault-text"
                            >
                              <option value="">Root</option>
                              {folders
                                .filter((candidate) => !excludedIds.has(candidate.folderId))
                                .map((candidate) => (
                                  <option key={candidate.folderId} value={candidate.folderId}>
                                    {getFolderPath(candidate, folders)}
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              disabled={folderBusy !== null}
                              onClick={() => {
                                setFolderBusy(folder.folderId);
                                void moveFolder(folder.folderId, moveParentId || null)
                                  .then(() => {
                                    setMovingId(null);
                                    showToast('success', 'Folder moved');
                                  })
                                  .catch((error: unknown) => {
                                    showToast('error', error instanceof Error ? error.message : 'Could not move folder');
                                  })
                                  .finally(() => setFolderBusy(null));
                              }}
                              className="min-h-11 px-2 text-xs font-medium text-vault-text hover:bg-vault-elevated disabled:opacity-40"
                            >
                              Move
                            </button>
                            <button
                              type="button"
                              disabled={folderBusy !== null}
                              onClick={() => setMovingId(null)}
                              className="min-h-11 px-2 text-xs text-vault-muted hover:bg-vault-elevated"
                            >
                              Cancel
                            </button>
                          </>
                        ) : renaming ? (
                          <button
                            type="button"
                            disabled={folderBusy !== null}
                            onClick={() => {
                              const name = renameValue.trim();
                              if (!name) return;
                              setFolderBusy(folder.folderId);
                              void renameFolder(folder.folderId, name)
                                .then(() => {
                                  setRenamingId(null);
                                  showToast('success', 'Folder renamed');
                                })
                                .catch((error: unknown) => {
                                  showToast('error', error instanceof Error ? error.message : 'Could not rename folder');
                                })
                                .finally(() => setFolderBusy(null));
                            }}
                            className="min-h-11 px-2 text-xs font-medium text-vault-text hover:bg-vault-elevated disabled:opacity-40"
                          >
                            Save
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(folder.folderId);
                                setRenameValue(folder.name);
                              }}
                              className="min-h-11 px-2 text-xs text-vault-muted hover:bg-vault-elevated hover:text-vault-text"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMoveParentId(folder.parentFolderId || '');
                                setMovingId(folder.folderId);
                              }}
                              className="flex min-h-11 items-center gap-1 px-2 text-xs text-vault-muted hover:bg-vault-elevated hover:text-vault-text"
                            >
                              <ArrowRightLeft size={13} />
                              Move
                            </button>
                          </>
                        )}
                        {!moving && <button
                          type="button"
                          disabled={folderBusy !== null}
                          onClick={() => {
                            const mediaCount = vault.media.filter(
                              (item) => !item.trashedAt && excludedIds.has(item.folderId || ''),
                            ).length;
                            const folderCount = excludedIds.size;
                            const confirmed = window.confirm(
                              `Delete “${folder.name}” and its nested folders? This removes ${folderCount} folder(s); ${mediaCount} active media item(s) in the folder tree will be moved to Trash.`,
                            );
                            if (!confirmed) return;
                            setFolderBusy(folder.folderId);
                            void deleteFolder(folder.folderId)
                              .then(() =>
                                showToast(
                                  'success',
                                  mediaCount
                                    ? `${mediaCount} media item(s) moved to Trash; folder deleted`
                                    : `Folder “${folder.name}” deleted`,
                                ),
                              )
                              .catch((error: unknown) => {
                                showToast('error', error instanceof Error ? error.message : 'Could not delete folder');
                              })
                              .finally(() => setFolderBusy(null));
                          }}
                          className="min-h-11 px-2 text-xs text-vault-danger hover:bg-vault-danger/10 disabled:opacity-40"
                        >
                          Delete
                        </button>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </SettingsGroup>
        );

      case 'archive':
        return (
          <SettingsGroup
            title="Trash"
            description="Deleted media stays in Trash for 30 days, then is permanently deleted. You can restore it before it expires or delete it right away."
          >
            <SettingsRow
              anchor="trash"
              icon={<Trash2 size={18} />}
              title="Open Trash"
              summary={
                vault.trashCount
                  ? `${vault.trashCount} item(s) in Trash — restore or delete now`
                  : 'Items you delete from this vault appear here'
              }
              onClick={onOpenTrash}
            />
          </SettingsGroup>
        );

      case 'danger':
        return (
          <>
            <SettingsGroup
              title="Danger zone"
              description="Move all media to Trash or permanently destroy this vault. These actions affect everyone with access to this vault."
              danger
            >
              <SettingsRow
                anchor="trash-all"
                title="Move all media to Trash"
                summary={`Moves all ${vault.media.length} active item(s) to Trash. You can restore them within 30 days.`}
                align="start"
                trailing={
                  <button
                    onClick={() => setConfirmClearAll(true)}
                    disabled={vault.media.length === 0}
                    className="min-h-11 flex-shrink-0 border border-vault-danger/30 px-3 text-[10px] font-medium text-vault-danger transition-colors hover:bg-vault-danger/10 disabled:opacity-30"
                  >
                    Move to Trash
                  </button>
                }
              />
              <SettingsRow
                anchor="destroy-vault"
                title="Destroy vault"
                summary="Permanently removes the vault, its media and its share link."
                destructive
                align="start"
                trailing={
                  <button
                    onClick={() => setConfirmDestroy(true)}
                    className="min-h-11 flex-shrink-0 bg-vault-danger px-3 text-[10px] font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Destroy
                  </button>
                }
              />
            </SettingsGroup>
          </>
        );
    }
  };

  const sectionTitle =
    activeSection === 'details'
      ? 'Vault details'
      : activeSection === 'security'
        ? 'Security'
        : activeSection === 'recovery'
          ? 'Recovery & destruction'
          : activeSection === 'activity'
            ? 'Activity & history'
            : activeSection === 'access'
              ? 'Access & devices'
              : activeSection === 'export'
                ? 'Export'
                : activeSection === 'storage'
                  ? 'App & cache'
                  : activeSection === 'archive'
                    ? 'Trash'
                    : 'Danger zone';

  const homePanel = (
    <div className={`flex min-h-0 flex-1 flex-col ${isDesktop ? 'h-full' : ''}`}>
      <header className="safe-top sticky top-0 z-30 flex-shrink-0 border-b border-vault-border bg-vault-bg/95 backdrop-blur">
        <div className="flex min-h-14 items-center gap-2 px-page">
          <button
            onClick={onClose}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
            aria-label="Back to vault"
          >
            <ChevronRight size={20} className="rotate-180" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold text-vault-text">Settings</h1>
            <p className="mt-0.5 truncate text-[10px] text-vault-muted">{vault.name}</p>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-3xl px-page pb-16 pt-6">
          <SettingsSearch value={search} onChange={setSearch} />

          {search.trim() ? (
            <div className="mt-6">
              <SettingsGroup title="Settings">
                {results.length > 0 ? (
                  results.map((result) => (
                    <SettingsRow
                      key={`${result.section}-${result.label}`}
                      title={result.label}
                      summary={categoryById.get(result.section)?.label}
                      onClick={() => openSection(result.section, result.anchor)}
                    />
                  ))
                ) : (
                  <div className="px-4 py-6 text-center text-xs text-vault-muted">
                    No settings found
                  </div>
                )}
              </SettingsGroup>
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              <nav aria-label="Settings categories">
                <SettingsGroup>
                  {categories
                    .filter((category) => !category.danger)
                    .map((category) => (
                      <SettingsCategoryRow
                        key={category.id}
                        category={category}
                        active={isDesktop && activeSection === category.id}
                        onClick={() => openSection(category.id)}
                      />
                    ))}
                </SettingsGroup>
              </nav>
              <nav aria-label="Danger zone">
                <SettingsGroup danger>
                  {categories
                    .filter((category) => category.danger)
                    .map((category) => (
                      <SettingsCategoryRow
                        key={category.id}
                        category={category}
                        active={isDesktop && activeSection === category.id}
                        onClick={() => openSection(category.id)}
                      />
                    ))}
                </SettingsGroup>
              </nav>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const detailPanel = activeSection ? (
    <SettingsSubScreen
      title={sectionTitle ?? ''}
      subtitle="Settings"
      onBack={closeSection}
      showBack={!isDesktop}
    >
      {sectionContent(activeSection)}
    </SettingsSubScreen>
  ) : null;

  return (
    <div className="flex h-dvh-app flex-col bg-vault-bg">
      {isDesktop ? (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-72 flex-shrink-0 flex-col border-r border-vault-border bg-vault-surface/40">
            {homePanel}
          </aside>
          <div className="min-w-0 flex-1">{detailPanel}</div>
        </div>
      ) : activeSection ? (
        <div className="flex min-h-0 flex-1 flex-col">{detailPanel}</div>
      ) : (
        homePanel
      )}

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
        title={`Move all ${vault.media.length} media item(s) to Trash?`}
        description="Every active item moves to Trash, where it stays recoverable for 30 days before being permanently deleted. The vault and its settings remain."
        consequences={[
          `${vault.media.length} media file(s) will leave this vault and move to Trash`,
          'Items can be restored from Trash within 30 days',
          'Selected-only share links will become empty',
          'After 30 days, or if you choose Delete now, items are permanently deleted',
        ]}
        phrase="MOVE TO TRASH"
        confirmLabel="Move all to Trash"
        onConfirm={async () => {
          await onDeleteAll();
          setConfirmClearAll(false);
          showToast('success', 'All media moved to Trash');
        }}
      />

      <DangerConfirmDialog
        open={confirmDestroy}
        onOpenChange={setConfirmDestroy}
        title={`Destroy “${vault.name}” forever?`}
        description="The vault, its media, configured security settings and public share link will be permanently removed and you will lose access to it."
        consequences={[
          `The vault “${vault.name}” will be removed from the server`,
          `${vault.media.length} media file(s) will no longer be accessible`,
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
