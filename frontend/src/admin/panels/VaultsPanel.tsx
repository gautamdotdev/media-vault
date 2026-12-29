import { useEffect, useState } from "react";
import {
  Archive,
  ChevronRight,
  Folder,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  ShieldOff,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import type { ArchiveGrant, UploadJob } from "@/lib/api";
import { adminApi, type AdminStorageAccount, type AdminVault } from "../adminApi";
import { useAdminConsole } from "../adminContext";
import { formatBytes, formatDate, formatRelative, shortId } from "../format";
import { adminErrorMessage, useAdminData } from "../useAdminData";
import { persistOpenedVaultSession } from "@/lib/openAdminVault";
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminEmpty,
  AdminError,
  AdminField,
  AdminInput,
  AdminLoading,
  AdminPagination,
  AdminSelect,
  statusTone,
} from "../components/AdminUI";

export function VaultsPanel() {
  const { runDestructive, notify } = useAdminConsole();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"active" | "destroyed" | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pinValue, setPinValue] = useState("");
  const [destroyText, setDestroyText] = useState("");
  const [destroyOpen, setDestroyOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, loading, error, reload } = useAdminData(
    "vaults",
    async () => {
      const [list, storage] = await Promise.all([
        adminApi.listVaults({ page, limit: 25, search: query, status }),
        adminApi.getStorage(),
      ]);
      return { ...list, accounts: storage.accounts };
    },
    [page, query, status],
  );

  const detail = useAdminData(
    "vault-detail",
    async () => (selectedId ? adminApi.getVault(selectedId) : null),
    [selectedId],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!detail.data) return;
    setPinValue(detail.data.vault.storagePin || "");
    setDestroyOpen(false);
    setDestroyText("");
  }, [detail.data]);

  const selectVault = (vaultId: string) => {
    setSelectedId((current) => (current === vaultId ? null : vaultId));
    setActionError(null);
  };

  const savePin = async () => {
    if (!selectedId) return;
    setBusy("pin");
    setActionError(null);
    try {
      await runDestructive(() => adminApi.pinVault(selectedId, pinValue || null));
      notify("Storage pin updated", "success");
      await Promise.all([detail.reload(), reload()]);
    } catch (pinError) {
      setActionError(adminErrorMessage(pinError));
    } finally {
      setBusy(null);
    }
  };

  const destroy = async () => {
    if (!selectedId || !detail.data) return;
    if (destroyText !== detail.data.vault.vaultId) {
      setActionError("Type the exact vault ID to confirm.");
      return;
    }
    setBusy("destroy");
    setActionError(null);
    try {
      await runDestructive(() => adminApi.destroyVault(selectedId));
      notify("Vault destroyed; media was archived", "success");
      setDestroyOpen(false);
      setDestroyText("");
      await Promise.all([detail.reload(), reload()]);
    } catch (destroyError) {
      setActionError(adminErrorMessage(destroyError));
    } finally {
      setBusy(null);
    }
  };

  const openVault = async (vaultId: string) => {
    setBusy("open");
    setActionError(null);
    try {
      const result = await adminApi.openVault(vaultId);
      if (!result.token || !result.expiresAt || !result.vault) {
        throw new Error("Vault session could not be opened");
      }
      await persistOpenedVaultSession(result);
      notify("Vault session opened", "success");
      window.location.assign(`/vault/${result.vault.id}`);
    } catch (openError) {
      setActionError(adminErrorMessage(openError));
    } finally {
      setBusy(null);
    }
  };

  const accounts = data?.accounts ?? [];
  const vaults = data?.vaults ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Vaults</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Destroying a vault archives its media and disables sharing and biometrics. Nothing is
            deleted from Cloudinary.
          </p>
        </div>
        <AdminButton size="sm" onClick={() => void reload()} disabled={loading}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
        </AdminButton>
      </div>

      {error && <AdminError>{error}</AdminError>}

      <AdminCard bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-vault-border p-3">
          <div className="relative w-full min-w-0 sm:min-w-[180px] sm:flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted" />
            <AdminInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search vault ID or name…"
              className="pl-9"
            />
          </div>
          <AdminSelect
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value as typeof status);
            }}
            className="w-full sm:w-auto"
          >
            <option value="all">All vaults</option>
            <option value="active">Active</option>
            <option value="destroyed">Destroyed</option>
          </AdminSelect>
        </div>

        {loading && !data ? (
          <AdminLoading label="Loading vaults…" />
        ) : vaults.length === 0 ? (
          <AdminEmpty>No vaults match this filter.</AdminEmpty>
        ) : (
          <>
            <div className="divide-y divide-vault-border md:hidden">
              {vaults.map((vault) => (
                <button
                  key={vault.vaultId}
                  type="button"
                  onClick={() => selectVault(vault.vaultId)}
                  className={`block w-full px-3 py-3 text-left transition-colors ${
                    selectedId === vault.vaultId ? "bg-vault-elevated/60" : "hover:bg-vault-elevated/40"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-vault-text">
                        {vault.name || "(unnamed)"}
                      </p>
                      <p className="truncate font-mono text-[10px] text-vault-muted">{vault.vaultId}</p>
                    </div>
                    <AdminBadge tone={vault.destroyedAt ? "danger" : statusTone("active")}>
                      {vault.destroyedAt ? "destroyed" : "active"}
                    </AdminBadge>
                    <ChevronRight
                      size={15}
                      className={`mt-0.5 flex-shrink-0 text-vault-muted transition-transform ${
                        selectedId === vault.vaultId ? "rotate-90" : ""
                      }`}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-vault-muted">
                    <span>
                      {vault.mediaCount} media · {formatBytes(vault.mediaBytes)}
                    </span>
                    <span>
                      {vault.archivedCount} archived · {formatBytes(vault.archivedBytes)}
                    </span>
                    <span>{vault.storagePin || vault.storageAccountKey || "auto"}</span>
                    <span>{formatDate(vault.createdAt)}</span>
                    {vault.shareEnabled && <span className="text-vault-warning">shared</span>}
                    {vault.biometricRequired && <span>biometric</span>}
                    {vault.trashCount > 0 && (
                      <span className="text-vault-danger">
                        +{vault.trashCount} trash
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px] text-left text-[11px]">
              <thead className="border-b border-vault-border text-[10px] uppercase tracking-wider text-vault-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Vault</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Media</th>
                  <th className="px-3 py-2 font-medium">Archive</th>
                  <th className="px-3 py-2 font-medium">Storage</th>
                  <th className="px-3 py-2 font-medium">Sharing</th>
                  <th className="px-3 py-2 font-medium">Created</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-vault-border">
                {vaults.map((vault) => (
                  <tr
                    key={vault.vaultId}
                    onClick={() => selectVault(vault.vaultId)}
                    className={`cursor-pointer transition-colors hover:bg-vault-elevated/60 ${
                      selectedId === vault.vaultId ? "bg-vault-elevated/60" : ""
                    }`}
                  >
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-vault-text">{vault.name || "(unnamed)"}</p>
                      <p className="font-mono text-[10px] text-vault-muted">{vault.vaultId}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <AdminBadge tone={vault.destroyedAt ? "danger" : statusTone("active")}>
                        {vault.destroyedAt ? "destroyed" : "active"}
                      </AdminBadge>
                    </td>
                    <td className="px-3 py-2.5 text-vault-text">
                      {vault.mediaCount}
                      <span className="text-vault-muted"> · {formatBytes(vault.mediaBytes)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-vault-text">
                      {vault.archivedCount}
                      <span className="text-vault-muted"> · {formatBytes(vault.archivedBytes)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-vault-muted">
                      {vault.storagePin || vault.storageAccountKey || "auto"}
                    </td>
                    <td className="px-3 py-2.5">
                      {vault.shareEnabled ? (
                        <AdminBadge tone="warning">shared</AdminBadge>
                      ) : (
                        <span className="text-vault-muted">off</span>
                      )}
                      {vault.biometricRequired && (
                        <AdminBadge tone="default" className="ml-1">
                          biometric
                        </AdminBadge>
                      )}
                      {vault.destroyedAt || vault.trashCount > 0 ? null : (
                        <AdminButton
                          size="sm"
                          variant="ghost"
                          onClick={() => void openVault(vault.vaultId)}
                        >
                          <HardDrive size={13} /> Open
                        </AdminButton>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-vault-muted">{formatDate(vault.createdAt)}</td>
                    <td className="px-3 py-2.5 text-vault-muted">
                      <ChevronRight
                        size={14}
                        className={selectedId === vault.vaultId ? "rotate-90 transition-transform" : "transition-transform"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        <AdminPagination pagination={data?.pagination ?? null} onPage={setPage} disabled={loading} />
      </AdminCard>

      {selectedId && (
        <AdminCard
          title={`Vault detail · ${selectedId}`}
          actions={
            <AdminButton size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
              <X size={13} /> Close
            </AdminButton>
          }
        >
          {detail.loading && !detail.data ? (
            <AdminLoading label="Loading vault detail…" />
          ) : detail.error ? (
            <AdminError>{detail.error}</AdminError>
          ) : detail.data ? (
            <VaultDetail
              vault={detail.data.vault}
              grant={detail.data.grant}
              jobs={detail.data.jobs}
              accounts={accounts}
              pinValue={pinValue}
              onPinChange={setPinValue}
              onSavePin={() => void savePin()}
              pinBusy={busy === "pin"}
              destroyOpen={destroyOpen}
              onToggleDestroy={() => {
                setDestroyOpen((current) => !current);
                setDestroyText("");
                setActionError(null);
              }}
              destroyText={destroyText}
              onDestroyTextChange={setDestroyText}
              onDestroy={() => void destroy()}
              destroyBusy={busy === "destroy"}
              actionError={actionError}
              openVault={() => void openVault(selectedId)}
            />
          ) : null}
        </AdminCard>
      )}
    </div>
  );
}

function VaultDetail({
  vault,
  grant,
  jobs,
  accounts,
  pinValue,
  onPinChange,
  onSavePin,
  pinBusy,
  destroyOpen,
  onToggleDestroy,
  destroyText,
  onDestroyTextChange,
  onDestroy,
  destroyBusy,
  actionError,
  openVault,
}: {
  vault: AdminVault;
  grant: ArchiveGrant | null;
  jobs: UploadJob[];
  accounts: AdminStorageAccount[];
  pinValue: string;
  onPinChange: (value: string) => void;
  onSavePin: () => void;
  pinBusy: boolean;
  destroyOpen: boolean;
  onToggleDestroy: () => void;
  destroyText: string;
  onDestroyTextChange: (value: string) => void;
  onDestroy: () => void;
  destroyBusy: boolean;
  actionError: string | null;
  openVault: () => void;
}) {
  return (
    <div className="space-y-4">
      {actionError && <AdminError>{actionError}</AdminError>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <DetailStat label="Media" value={`${vault.mediaCount} · ${vault.mediaSize}`} />
        <DetailStat label="Active media" value={`${vault.activeMediaCount ?? 0}`} />
        <DetailStat label="Trash" value={`${vault.trashCount ?? 0}`} />
        <DetailStat label="Created" value={formatDate(vault.createdAt)} />
        <DetailStat label="Updated" value={formatRelative(vault.updatedAt)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="border border-vault-border p-3">
          <p className="mb-2 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-vault-muted">
            <HardDrive size={12} /> Storage pin
          </p>
          <div className="flex items-center gap-2">
            <AdminSelect value={pinValue} onChange={(event) => onPinChange(event.target.value)}>
              <option value="">Automatic routing</option>
              {accounts.map((account) => (
                <option key={account.key} value={account.key}>
                  {account.label} ({account.key})
                </option>
              ))}
            </AdminSelect>
            <AdminButton size="sm" onClick={onSavePin} disabled={pinBusy}>
              {pinBusy && <Loader2 size={13} className="animate-spin" />}
              Save
            </AdminButton>
          </div>
        </div>

        <div className="border border-vault-border p-3">
          <p className="mb-2 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-vault-muted">
            <UserRound size={12} /> Access
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-vault-muted">
            <AdminBadge tone={vault.shareEnabled ? "warning" : "muted"}>
              sharing {vault.shareEnabled ? "on" : "off"}
            </AdminBadge>
            <AdminBadge tone={vault.biometricRequired ? "default" : "muted"}>
              biometric {vault.biometricRequired ? "required" : "off"}
            </AdminBadge>
            {grant ? (
              <AdminBadge tone={statusTone("approved")}>
                grant until {formatDate(grant.expiresAt)}
              </AdminBadge>
            ) : (
              <span>no archive grant</span>
            )}
          </div>
          {vault.recoveryEmail && (
            <p className="mt-2 text-[10px] text-vault-muted">
              <Mail size={12} className="mt-0.5 flex-shrink-0" /> Recovery email: {vault.recoveryEmail}
            </p>
          )}
          {vault.scheduledDestroyAt && (
            <p className="mt-2 text-[10px] text-vault-warning">
              <Clock size={12} className="mt-0.5 flex-shrink-0" /> Scheduled destruction:
              {formatDate(vault.scheduledDestroyAt)}
            </p>
          )}
          {vault.destroyedAt && (
            <p className="mt-2 text-[10px] text-vault-danger">
              Destroyed {formatDate(vault.destroyedAt)} · {vault.destroyedReason || "no reason"}
            </p>
          )}
        </div>
      </div>

      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-vault-muted">
          <Archive size={12} /> Recent upload jobs
        </p>
        {jobs.length === 0 ? (
          <p className="text-[11px] text-vault-muted">No upload jobs for this vault.</p>
        ) : (
          <div className="divide-y divide-vault-border border border-vault-border">
            {jobs.map((job) => (
              <div key={job.jobId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[10px]">
                <AdminBadge tone={statusTone(job.status)}>{job.status}</AdminBadge>
                <span className="min-w-0 flex-1 truncate text-vault-text">{job.fileName}</span>
                <span className="text-vault-muted">{formatBytes(job.fileSize)}</span>
                <span className="font-mono text-vault-muted">{shortId(job.jobId)}</span>
                <span className="text-vault-muted">{formatRelative(job.updatedAt)}</span>
              </div>
            ))}
          </div>
        )}
        {vault.destroyedAt ? null : (
          <AdminButton
            size="sm"
            variant="ghost"
            onClick={() => void openVault(vault.vaultId)}
            className="mt-2"
          >
            <HardDrive size={13} /> Open vault
          </AdminButton>
        )}
      </div>

      {vault.destroyedAt && (
        <div className="border border-vault-danger/30 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldOff size={14} className="text-vault-danger" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-vault-danger">Destroy vault</p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-vault-muted">
                Media is moved to the backup archive, uploads are cancelled, sharing is disabled and
                biometric credentials are revoked. This cannot be undone from the admin console.
              </p>
            </div>
            <AdminButton size="sm" variant="danger" onClick={onToggleDestroy}>
              {destroyOpen ? "Cancel" : "Destroy…"}
            </AdminButton>
          </div>
          {destroyOpen && (
            <div className="mt-3 space-y-2">
              <AdminField label={`Type “${vault.vaultId}” to confirm`}>
                <AdminInput
                  value={destroyText}
                  onChange={(event) => onDestroyTextChange(event.target.value)}
                  placeholder={vault.vaultId}
                  spellCheck={false}
                />
              </AdminField>
              <AdminButton
                size="sm"
                variant="danger"
                onClick={onDestroy}
                disabled={destroyBusy || destroyText !== vault.vaultId}
              >
                {destroyBusy && <Loader2 size={13} className="animate-spin" />}
                Permanently destroy vault
              </AdminButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DetailStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-vault-border p-3">
      <p className="text-[10px] uppercase tracking-wider text-vault-muted">{label}</p>
      <p className="mt-1 text-xs font-medium text-vault-text">{value}</p>
    </div>
  );
}
