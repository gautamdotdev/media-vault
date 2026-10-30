import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Archive,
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
import { useMediaQuery } from '@/hooks/use-media-query';
import {
  SettingsCategoryRow,
  SettingsGroup,
  SettingsRow,
  SettingsSearch,
  SettingsSubScreen,
  type SettingsCategory,
} from './settings/SettingsPrimitives';
import type { Vault } from './types';

const SECTION_IDS = [
  'details',
  'security',
  'activity',
  'access',
  'export',
  'storage',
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
  { section: 'activity', label: 'Login history', anchor: 'login-history', keywords: 'sign in sessions devices' },
  { section: 'activity', label: 'All activity', anchor: 'all-activity', keywords: 'log audit sharing changes' },
  { section: 'access', label: 'Remove from this device', anchor: 'remove-device', keywords: 'logout sign out local' },
  { section: 'export', label: 'Export vault', anchor: 'export', keywords: 'download zip backup' },
  { section: 'storage', label: 'Cached media', anchor: 'cache', keywords: 'storage clear app cache refresh' },
  { section: 'archive', label: 'Backup archive', anchor: 'archive', keywords: 'deleted restore recover' },
  { section: 'danger', label: 'Archive all media', anchor: 'archive-all', keywords: 'clear empty remove' },
  { section: 'danger', label: 'Destroy vault', anchor: 'destroy-vault', keywords: 'delete permanent remove' },
];

function isSection(value: string | null): value is SectionId {
  return value !== null && (SECTION_IDS as readonly string[]).includes(value);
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
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDestroy, setConfirmDestroy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [search, setSearch] = useState('');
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
        id: 'archive',
        label: 'Backup archive',
        summary: 'Restore media removed from this vault',
        icon: <Archive size={18} />,
      },
      {
        id: 'danger',
        label: 'Danger zone',
        summary: 'Archive all media or destroy this vault',
        icon: <ShieldAlert size={18} />,
        danger: true,
      },
    ],
    [vault.name, vault.security?.biometricRequired],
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

      case 'archive':
        return (
          <SettingsGroup
            title="Backup archive"
            description="Deleted media is preserved in an administrator-only archive."
          >
            <SettingsRow
              anchor="archive"
              icon={<Archive size={18} />}
              title="Open backup archive"
              summary="Request time-limited access to view or download archived media"
              onClick={onOpenArchive}
            />
          </SettingsGroup>
        );

      case 'danger':
        return (
          <>
            <SettingsGroup
              title="Danger zone"
              description="Media is moved to the secure archive, never destroyed. These actions cannot be undone from the app."
              danger
            >
              <SettingsRow
                anchor="archive-all"
                title="Archive all media"
                summary={`Moves all ${vault.media.length} item(s) to the backup archive. The vault itself stays.`}
                align="start"
                trailing={
                  <button
                    onClick={() => setConfirmClearAll(true)}
                    disabled={vault.media.length === 0}
                    className="min-h-11 flex-shrink-0 border border-vault-danger/30 px-3 text-[10px] font-medium text-vault-danger transition-colors hover:bg-vault-danger/10 disabled:opacity-30"
                  >
                    Archive
                  </button>
                }
              />
              <SettingsRow
                anchor="destroy-vault"
                title="Destroy vault"
                summary="Removes the vault and its share link. Its media stays in the secure archive."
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
        : activeSection === 'activity'
          ? 'Activity & history'
          : activeSection === 'access'
            ? 'Access & devices'
            : activeSection === 'export'
              ? 'Export'
              : activeSection === 'storage'
                ? 'App & cache'
                : activeSection === 'archive'
                  ? 'Backup archive'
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
