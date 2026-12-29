import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  HardDrive,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import {
  adminApi,
  type AdminMigration,
  type AdminStorageAccount,
  type StorageProvider,
} from "../adminApi";
import { useAdminConsole } from "../adminContext";
import { formatBytes, formatDate, formatRelative } from "../format";
import { adminErrorMessage, useAdminData } from "../useAdminData";
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminError,
  AdminField,
  AdminInput,
  AdminLoading,
  AdminSelect,
  UsageBar,
  statusTone,
} from "../components/AdminUI";

interface AddAccountForm {
  provider: StorageProvider;
  label: string;
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  bucket: string;
  region: string;
  endpoint: string;
  publicBaseUrl: string;
  accessKeyId: string;
  secretAccessKey: string;
  priority: string;
  weight: string;
  capacityBytes: string;
  maxFileBytes: string;
}

const emptyAddForm: AddAccountForm = {
  provider: "cloudinary",
  label: "",
  cloudName: "",
  apiKey: "",
  apiSecret: "",
  bucket: "",
  region: "auto",
  endpoint: "",
  publicBaseUrl: "",
  accessKeyId: "",
  secretAccessKey: "",
  priority: "100",
  weight: "1",
  capacityBytes: "",
  maxFileBytes: "",
};

interface EditAccountForm {
  label: string;
  status: AdminStorageAccount["status"];
  priority: string;
  weight: string;
  capacityBytes: string;
  maxFileBytes: string;
}

export function StoragePanel() {
  const { runDestructive, notify } = useAdminConsole();
  const { data, loading, error, reload, setError } = useAdminData(
    "storage",
    async () => {
      const [storage, migrations] = await Promise.all([
        adminApi.getStorage(),
        adminApi.listMigrations(),
      ]);
      return { storage, migrations };
    },
    [],
  );

  const [settings, setSettings] = useState({
    strategy: "fill-first" as "fill-first" | "least-used" | "round-robin",
    fillThresholdPct: "90",
    defaultAcceptingUploads: true,
    primaryStorageAccountKey: "",
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState<AddAccountForm>(emptyAddForm);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditAccountForm | null>(null);
  const [rotateKey, setRotateKey] = useState<string | null>(null);
  const [rotateForm, setRotateForm] = useState({ apiKey: "", apiSecret: "" });
  const [migrationSource, setMigrationSource] = useState("");
  const [migrationTarget, setMigrationTarget] = useState("");

  useEffect(() => {
    if (!data || settingsLoaded) return;
    setSettings({
      strategy: data.storage.settings.strategy,
      fillThresholdPct: String(data.storage.settings.fillThresholdPct),
      defaultAcceptingUploads: data.storage.settings.defaultAcceptingUploads,
      primaryStorageAccountKey: data.storage.settings.primaryStorageAccountKey || "",
    });
    setSettingsLoaded(true);
    if (!migrationSource && data.storage.accounts.length) {
      setMigrationSource(data.storage.accounts[0].key);
    }
  }, [data, settingsLoaded, migrationSource]);

  const accounts = data?.storage.accounts ?? [];
  const migrations = data?.migrations ?? [];

  const run = async (key: string, action: () => Promise<unknown>, success: string): Promise<boolean> => {
    setBusy(key);
    setError(null);
    try {
      await action();
      notify(success, "success");
      await reload();
      return true;
    } catch (actionError) {
      setError(adminErrorMessage(actionError));
      notify(adminErrorMessage(actionError), "error");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    await run(
      "settings",
      () =>
        runDestructive(() =>
          adminApi.updateStorageSettings({
            strategy: settings.strategy,
            fillThresholdPct: Number(settings.fillThresholdPct) || 90,
            defaultAcceptingUploads: settings.defaultAcceptingUploads,
            primaryStorageAccountKey: settings.primaryStorageAccountKey || null,
          }),
        ),
      "Storage settings saved",
    );
  };

  const createAccount = async (event: FormEvent) => {
    event.preventDefault();
    const requiredFields =
      addForm.provider === "cloudinary"
        ? [addForm.label, addForm.cloudName, addForm.apiKey, addForm.apiSecret]
        : [addForm.label, addForm.bucket, addForm.endpoint, addForm.accessKeyId, addForm.secretAccessKey];
    if (requiredFields.some((value) => !value.trim())) {
      setError(
        addForm.provider === "cloudinary"
          ? "Label, cloud name, API key and API secret are required."
          : "Label, bucket, endpoint, access key ID and secret access key are required.",
      );
      return;
    }
    const created = await run(
      "create",
      () =>
        runDestructive(() =>
          adminApi.createAccount({
            provider: addForm.provider,
            label: addForm.label.trim(),
            ...(addForm.provider === "cloudinary"
              ? {
                  cloudName: addForm.cloudName.trim(),
                  apiKey: addForm.apiKey.trim(),
                  apiSecret: addForm.apiSecret.trim(),
                }
              : {
                  bucket: addForm.bucket.trim(),
                  region: addForm.region.trim() || "auto",
                  endpoint: addForm.endpoint.trim(),
                  publicBaseUrl: addForm.publicBaseUrl.trim() || undefined,
                  accessKeyId: addForm.accessKeyId.trim(),
                  secretAccessKey: addForm.secretAccessKey.trim(),
                }),
            priority: addForm.priority ? Number(addForm.priority) : undefined,
            weight: addForm.weight ? Number(addForm.weight) : undefined,
            capacityBytes: addForm.capacityBytes ? Number(addForm.capacityBytes) : null,
            maxFileBytes: addForm.maxFileBytes ? Number(addForm.maxFileBytes) : null,
          }),
        ),
        `${addForm.provider === "r2" ? "Cloudflare R2" : "Cloudinary"} account added`,
    );
    if (!created) return;
    setAddForm(emptyAddForm);
    setShowAdd(false);
  };

  const startEdit = (account: AdminStorageAccount) => {
    setEditKey(account.key);
    setEditForm({
      label: account.label,
      status: account.status,
      priority: String(account.priority),
      weight: String(account.weight),
      capacityBytes: account.capacityBytes === null ? "" : String(account.capacityBytes),
      maxFileBytes: account.maxFileBytes === null ? "" : String(account.maxFileBytes),
    });
    setRotateKey(null);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editKey || !editForm) return;
    await run(
      `edit-${editKey}`,
      () =>
        runDestructive(() =>
          adminApi.updateAccount(editKey, {
            label: editForm.label.trim(),
            status: editForm.status,
            priority: Number(editForm.priority) || 0,
            weight: Number(editForm.weight) || 0,
            capacityBytes: editForm.capacityBytes ? Number(editForm.capacityBytes) : null,
            maxFileBytes: editForm.maxFileBytes ? Number(editForm.maxFileBytes) : null,
          }),
        ),
      "Storage account updated",
    );
    setEditKey(null);
    setEditForm(null);
  };

  const rotate = async (event: FormEvent) => {
    event.preventDefault();
    if (!rotateKey || !rotateForm.apiKey.trim() || !rotateForm.apiSecret.trim()) {
      setError("Enter both the new API key and API secret.");
      return;
    }
    await run(
      `rotate-${rotateKey}`,
      () =>
        runDestructive(() =>
          adminApi.rotateCredentials(rotateKey, {
            apiKey: rotateForm.apiKey.trim(),
            apiSecret: rotateForm.apiSecret.trim(),
          }),
        ),
      "Credentials rotated",
    );
    setRotateKey(null);
    setRotateForm({ apiKey: "", apiSecret: "" });
  };

  const retire = async (account: AdminStorageAccount) => {
    if (
      !window.confirm(
        `Retire “${account.label}”? Existing media stays readable, but no new uploads will use this account.`,
      )
    ) {
      return;
    }
    await run(
      `retire-${account.key}`,
      () => runDestructive(() => adminApi.retireAccount(account.key)),
      "Storage account retired",
    );
  };

  const startMigration = async (event: FormEvent) => {
    event.preventDefault();
    if (!migrationSource) {
      setError("Choose a source storage account.");
      return;
    }
    await run(
      "migration-start",
      () =>
        runDestructive(() =>
          adminApi.startMigration({
            sourceKey: migrationSource,
            targetKey: migrationTarget || null,
          }),
        ),
      "Migration started",
    );
  };

  const migrationAction = async (migration: AdminMigration, action: "run" | "cancel") => {
    if (action === "cancel" && !window.confirm("Cancel this migration? The source account becomes read-only.")) {
      return;
    }
    await run(
      `${action}-${migration.id}`,
      () =>
        action === "run"
          ? adminApi.runMigration(migration.id)
          : runDestructive(() => adminApi.cancelMigration(migration.id)),
      action === "run" ? "Migration batch processed" : "Migration cancelled",
    );
  };

  if (loading && !data) return <AdminLoading label="Loading storage pool…" />;
  if (!data) return error ? <AdminError>{error}</AdminError> : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Storage pool</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Manage Cloudinary and Cloudflare R2 accounts. Credentials are encrypted and stay on the server.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AdminButton size="sm" onClick={() => void reload()} disabled={loading}>
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </AdminButton>
          <AdminButton size="sm" variant="primary" onClick={() => setShowAdd((current) => !current)}>
            <Plus size={13} /> Add account
          </AdminButton>
        </div>
      </div>

      {error && <AdminError>{error}</AdminError>}

      {showAdd && (
        <AdminCard
          title={`Add ${addForm.provider === "r2" ? "Cloudflare R2" : "Cloudinary"} account`}
          description="Credentials are tested and encrypted with AES-256-GCM before storage."
          actions={
            <AdminButton size="sm" variant="ghost" onClick={() => setShowAdd(false)}>
              <X size={13} /> Close
            </AdminButton>
          }
        >
          <form onSubmit={(event) => void createAccount(event)} className="grid gap-3 sm:grid-cols-2">
            <AdminField label="Provider">
              <AdminSelect
                value={addForm.provider}
                onChange={(event) => {
                  const provider = event.target.value as StorageProvider;
                  setAddForm({
                    ...addForm,
                    provider,
                    cloudName: "",
                    apiKey: "",
                    apiSecret: "",
                    bucket: "",
                    region: "auto",
                    endpoint: "",
                    publicBaseUrl: "",
                    accessKeyId: "",
                    secretAccessKey: "",
                  });
                }}
              >
                <option value="cloudinary">Cloudinary</option>
                <option value="r2">Cloudflare R2</option>
              </AdminSelect>
            </AdminField>
            <AdminField label="Label">
              <AdminInput
                value={addForm.label}
                onChange={(event) => setAddForm({ ...addForm, label: event.target.value })}
                placeholder={addForm.provider === "r2" ? "Primary R2 bucket" : "Backup Cloudinary"}
              />
            </AdminField>
            {addForm.provider === "cloudinary" ? (
              <>
                <AdminField label="Cloud name">
                  <AdminInput
                    value={addForm.cloudName}
                    onChange={(event) => setAddForm({ ...addForm, cloudName: event.target.value })}
                    placeholder="my-cloud"
                    spellCheck={false}
                  />
                </AdminField>
                <AdminField label="API key">
                  <AdminInput
                    value={addForm.apiKey}
                    onChange={(event) => setAddForm({ ...addForm, apiKey: event.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </AdminField>
                <AdminField label="API secret">
                  <AdminInput
                    type="password"
                    value={addForm.apiSecret}
                    onChange={(event) => setAddForm({ ...addForm, apiSecret: event.target.value })}
                    autoComplete="new-password"
                  />
                </AdminField>
              </>
            ) : (
              <>
                <AdminField label="Bucket name">
                  <AdminInput
                    value={addForm.bucket}
                    onChange={(event) => setAddForm({ ...addForm, bucket: event.target.value })}
                    placeholder="my-media-bucket"
                    spellCheck={false}
                  />
                </AdminField>
                <AdminField label="S3 API endpoint" hint="Use the endpoint shown in your Cloudflare R2 bucket settings.">
                  <AdminInput
                    type="url"
                    value={addForm.endpoint}
                    onChange={(event) => setAddForm({ ...addForm, endpoint: event.target.value })}
                    placeholder="https://<account-id>.r2.cloudflarestorage.com"
                    spellCheck={false}
                  />
                </AdminField>
                <AdminField label="Access key ID">
                  <AdminInput
                    value={addForm.accessKeyId}
                    onChange={(event) => setAddForm({ ...addForm, accessKeyId: event.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </AdminField>
                <AdminField label="Secret access key">
                  <AdminInput
                    type="password"
                    value={addForm.secretAccessKey}
                    onChange={(event) => setAddForm({ ...addForm, secretAccessKey: event.target.value })}
                    autoComplete="new-password"
                  />
                </AdminField>
                <AdminField label="Region" hint="Cloudflare R2 uses auto.">
                  <AdminInput
                    value={addForm.region}
                    onChange={(event) => setAddForm({ ...addForm, region: event.target.value })}
                    placeholder="auto"
                  />
                </AdminField>
                <AdminField label="Public base URL (optional)">
                  <AdminInput
                    type="url"
                    value={addForm.publicBaseUrl}
                    onChange={(event) => setAddForm({ ...addForm, publicBaseUrl: event.target.value })}
                    placeholder="https://media.example.com"
                    spellCheck={false}
                  />
                </AdminField>
              </>
            )}
            <AdminField label="Priority" hint="Lower numbers are preferred.">
              <AdminInput
                type="number"
                min={0}
                max={10000}
                value={addForm.priority}
                onChange={(event) => setAddForm({ ...addForm, priority: event.target.value })}
              />
            </AdminField>
            <AdminField label="Weight" hint="Used by the least-used / round-robin strategies.">
              <AdminInput
                type="number"
                min={0}
                max={1000}
                step="0.1"
                value={addForm.weight}
                onChange={(event) => setAddForm({ ...addForm, weight: event.target.value })}
              />
            </AdminField>
            <AdminField label="Capacity bytes" hint="Optional. Used for fill thresholds and usage bars.">
              <AdminInput
                type="number"
                min={0}
                value={addForm.capacityBytes}
                onChange={(event) => setAddForm({ ...addForm, capacityBytes: event.target.value })}
                placeholder="e.g. 26843545600"
              />
            </AdminField>
            <AdminField label="Max file bytes" hint="Optional per-file limit for this account.">
              <AdminInput
                type="number"
                min={0}
                value={addForm.maxFileBytes}
                onChange={(event) => setAddForm({ ...addForm, maxFileBytes: event.target.value })}
                placeholder="e.g. 524288000"
              />
            </AdminField>
            <div className="flex items-center justify-end gap-2 sm:col-span-2">
              <AdminButton variant="ghost" onClick={() => setAddForm(emptyAddForm)}>
                Reset
              </AdminButton>
              <AdminButton type="submit" variant="primary" disabled={busy === "create"}>
                {busy === "create" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                Validate & add
              </AdminButton>
            </div>
          </form>
        </AdminCard>
      )}

      <AdminCard
        title="Routing settings"
        description="A primary account receives all new uploads by itself; capacity errors do not spill into other accounts, and replication is skipped. Otherwise the routing strategy chooses accounts. Changes require password confirmation."
      >
        <form onSubmit={(event) => void saveSettings(event)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AdminField label="Primary storage account" hint="Uploads go only to this account while selected.">
            <AdminSelect
              value={settings.primaryStorageAccountKey}
              onChange={(event) =>
                setSettings({ ...settings, primaryStorageAccountKey: event.target.value })
              }
            >
              <option value="">Automatic (routing strategy)</option>
              {accounts
                .filter((account) => account.status === "active")
                .map((account) => (
                  <option key={account.key} value={account.key}>
                    {account.label} · {account.provider === "r2" ? "R2" : "Cloudinary"}
                  </option>
                ))}
            </AdminSelect>
          </AdminField>
          <AdminField label="Strategy">
            <AdminSelect
              value={settings.strategy}
              onChange={(event) =>
                setSettings({ ...settings, strategy: event.target.value as typeof settings.strategy })
              }
            >
              <option value="fill-first">Fill first</option>
              <option value="least-used">Least used</option>
              <option value="round-robin">Round robin</option>
            </AdminSelect>
          </AdminField>
          <AdminField label="Fill threshold %" hint="A fill-first account stops accepting uploads at this usage.">
            <AdminInput
              type="number"
              min={1}
              max={100}
              value={settings.fillThresholdPct}
              onChange={(event) => setSettings({ ...settings, fillThresholdPct: event.target.value })}
            />
          </AdminField>
          <AdminField label="New accounts accept uploads">
            <label className="flex h-[38px] items-center gap-2 border border-vault-border bg-vault-bg px-3 text-xs text-vault-text">
              <input
                type="checkbox"
                checked={settings.defaultAcceptingUploads}
                onChange={(event) =>
                  setSettings({ ...settings, defaultAcceptingUploads: event.target.checked })
                }
              />
              Enabled by default
            </label>
          </AdminField>
          <div className="sm:col-span-2 lg:col-span-4">
            <AdminButton type="submit" size="sm" disabled={busy === "settings"}>
              {busy === "settings" ? <Loader2 size={13} className="animate-spin" /> : <Settings2 size={13} />}
              Save settings
            </AdminButton>
          </div>
        </form>
      </AdminCard>

      <div className="space-y-3">
        {accounts.map((account) => (
          <AdminCard key={account.key} bodyClassName="p-0">
            <div className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center bg-vault-elevated text-vault-muted">
                  <HardDrive size={15} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-vault-text">{account.label}</p>
                  <p className="text-[10px] text-vault-muted">
                    {account.provider === "r2"
                      ? `Cloudflare R2 · ${account.bucket || "bucket unavailable"}`
                      : `Cloudinary · ${account.cloudName}`}
                    {" · "}<span className="font-mono">{account.key}</span> · {account.source}
                  </p>
                </div>
                <AdminBadge tone={statusTone(account.status)}>{account.status}</AdminBadge>
                {settings.primaryStorageAccountKey === account.key && (
                  <AdminBadge tone="success">primary</AdminBadge>
                )}
                <AdminBadge tone={statusTone(account.health?.state || "unknown")}>
                  {account.health?.state || "unknown"}
                </AdminBadge>
                {(account.provider === "r2" ? account.accessKeyLast4 : account.apiKeyLast4) && (
                  <span className="text-[10px] text-vault-muted">
                    {account.provider === "r2" ? "access key" : "key"} …
                    {account.provider === "r2" ? account.accessKeyLast4 : account.apiKeyLast4}
                  </span>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <AdminButton
                    size="sm"
                    variant="ghost"
                    disabled={busy === `test-${account.key}`}
                    onClick={() =>
                      void run(
                        `test-${account.key}`,
                        () => adminApi.testAccount(account.key),
                        "Connection test passed",
                      )
                    }
                  >
                    {busy === `test-${account.key}` ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={12} />
                    )}
                    Test
                  </AdminButton>
                  <AdminButton
                    size="sm"
                    variant="ghost"
                    disabled={busy === `usage-${account.key}`}
                    onClick={() =>
                      void run(
                        `usage-${account.key}`,
                        () => adminApi.refreshUsage(account.key),
                        "Usage refreshed",
                      )
                    }
                  >
                    {busy === `usage-${account.key}` ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <RefreshCw size={12} />
                    )}
                    Usage
                  </AdminButton>
                  <AdminButton size="sm" variant="ghost" onClick={() => startEdit(account)}>
                    <Pencil size={12} /> Edit
                  </AdminButton>
                  {account.source === "db" && (
                    <AdminButton
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRotateKey(account.key === rotateKey ? null : account.key);
                        setEditKey(null);
                      }}
                    >
                      <RotateCcw size={12} /> Rotate
                    </AdminButton>
                  )}
                  {account.canRemove && account.status !== "disabled" && (
                    <AdminButton
                      size="sm"
                      variant="danger"
                      disabled={busy === `retire-${account.key}`}
                      onClick={() => void retire(account)}
                    >
                      <Trash2 size={12} /> Retire
                    </AdminButton>
                  )}
                </div>
              </div>

              <div className="mt-3">
                <UsageBar used={account.usedBytes} total={account.capacityBytes} />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-vault-muted">
                  <span>{formatBytes(account.usedBytes)} used</span>
                  <span>{account.capacityBytes ? `of ${formatBytes(account.capacityBytes)}` : "no cap"}</span>
                  <span>{account.assetCount} assets</span>
                  <span>{formatBytes(account.archivedBytes)} archived</span>
                  <span>{account.archivedCount} archived items</span>
                  <span>priority {account.priority}</span>
                  <span>weight {account.weight}</span>
                  <span>checked {formatRelative(account.health?.checkedAt)}</span>
                </div>
                {account.health?.lastError && (
                  <p className="mt-1 text-[10px] text-vault-danger">{account.health.lastError}</p>
                )}
              </div>
            </div>

            {editKey === account.key && editForm && (
              <form
                onSubmit={(event) => void saveEdit(event)}
                className="grid gap-3 border-t border-vault-border bg-vault-bg/40 p-4 sm:grid-cols-2 lg:grid-cols-3"
              >
                <AdminField label="Label">
                  <AdminInput
                    value={editForm.label}
                    onChange={(event) => setEditForm({ ...editForm, label: event.target.value })}
                  />
                </AdminField>
                <AdminField label="Status">
                  <AdminSelect
                    value={editForm.status}
                    onChange={(event) =>
                      setEditForm({ ...editForm, status: event.target.value as AdminStorageAccount["status"] })
                    }
                  >
                    <option value="active">Active</option>
                    <option value="readonly">Read only</option>
                    <option value="draining">Draining</option>
                    <option value="disabled">Disabled</option>
                  </AdminSelect>
                </AdminField>
                <AdminField label="Priority">
                  <AdminInput
                    type="number"
                    min={0}
                    value={editForm.priority}
                    onChange={(event) => setEditForm({ ...editForm, priority: event.target.value })}
                  />
                </AdminField>
                <AdminField label="Weight">
                  <AdminInput
                    type="number"
                    min={0}
                    step="0.1"
                    value={editForm.weight}
                    onChange={(event) => setEditForm({ ...editForm, weight: event.target.value })}
                  />
                </AdminField>
                <AdminField label="Capacity bytes">
                  <AdminInput
                    type="number"
                    min={0}
                    value={editForm.capacityBytes}
                    onChange={(event) => setEditForm({ ...editForm, capacityBytes: event.target.value })}
                  />
                </AdminField>
                <AdminField label="Max file bytes">
                  <AdminInput
                    type="number"
                    min={0}
                    value={editForm.maxFileBytes}
                    onChange={(event) => setEditForm({ ...editForm, maxFileBytes: event.target.value })}
                  />
                </AdminField>
                <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-3">
                  <AdminButton
                    variant="ghost"
                    onClick={() => {
                      setEditKey(null);
                      setEditForm(null);
                    }}
                  >
                    Cancel
                  </AdminButton>
                  <AdminButton type="submit" variant="primary" disabled={busy === `edit-${account.key}`}>
                    {busy === `edit-${account.key}` && <Loader2 size={14} className="animate-spin" />}
                    Save account
                  </AdminButton>
                </div>
              </form>
            )}

            {rotateKey === account.key && (
              <form
                onSubmit={(event) => void rotate(event)}
                className="grid gap-3 border-t border-vault-border bg-vault-bg/40 p-4 sm:grid-cols-2"
              >
                <AdminField label="New API key">
                  <AdminInput
                    value={rotateForm.apiKey}
                    onChange={(event) => setRotateForm({ ...rotateForm, apiKey: event.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </AdminField>
                <AdminField label="New API secret">
                  <AdminInput
                    type="password"
                    value={rotateForm.apiSecret}
                    onChange={(event) => setRotateForm({ ...rotateForm, apiSecret: event.target.value })}
                    autoComplete="new-password"
                  />
                </AdminField>
                <div className="flex items-center justify-end gap-2 sm:col-span-2">
                  <AdminButton variant="ghost" onClick={() => setRotateKey(null)}>
                    Cancel
                  </AdminButton>
                  <AdminButton
                    type="submit"
                    variant="primary"
                    disabled={busy === `rotate-${account.key}`}
                  >
                    {busy === `rotate-${account.key}` && <Loader2 size={14} className="animate-spin" />}
                    Validate & rotate
                  </AdminButton>
                </div>
              </form>
            )}
          </AdminCard>
        ))}
      </div>

      <AdminCard
        title="Migrations"
        description="Move media between storage accounts. Batches are processed on demand or by the internal sweeper."
      >
        <form onSubmit={(event) => void startMigration(event)} className="grid gap-3 sm:grid-cols-3">
          <AdminField label="Source account">
            <AdminSelect value={migrationSource} onChange={(event) => setMigrationSource(event.target.value)}>
              <option value="">Select source…</option>
              {accounts.map((account) => (
                <option key={account.key} value={account.key}>
                  {account.label} ({account.key})
                </option>
              ))}
            </AdminSelect>
          </AdminField>
          <AdminField label="Target account" hint="Leave empty to let the router choose.">
            <AdminSelect value={migrationTarget} onChange={(event) => setMigrationTarget(event.target.value)}>
              <option value="">Automatic</option>
              {accounts
                .filter((account) => account.key !== migrationSource && account.status === "active")
                .map((account) => (
                  <option key={account.key} value={account.key}>
                    {account.label} ({account.key})
                  </option>
                ))}
            </AdminSelect>
          </AdminField>
          <div className="flex items-end">
            <AdminButton type="submit" size="sm" disabled={busy === "migration-start"}>
              {busy === "migration-start" ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ArrowRightLeft size={13} />
              )}
              Start migration
            </AdminButton>
          </div>
        </form>

        <div className="mt-4 divide-y divide-vault-border border-t border-vault-border">
          {migrations.length === 0 ? (
            <p className="py-6 text-center text-xs text-vault-muted">No migrations have been started.</p>
          ) : (
            migrations.map((migration) => (
              <div key={migration.id} className="flex flex-wrap items-center gap-2 py-3">
                <AdminBadge tone={statusTone(migration.status)}>{migration.status}</AdminBadge>
                <span className="text-[11px] text-vault-text">
                  {migration.sourceKey} → {migration.targetKey || "auto"}
                </span>
                <span className="text-[10px] text-vault-muted">
                  {migration.movedCount} moved · {migration.failedCount} failed ·{" "}
                  {formatDate(migration.createdAt)}
                </span>
                {migration.lastError && (
                  <span className="w-full text-[10px] text-vault-danger">{migration.lastError}</span>
                )}
                <div className="ml-auto flex items-center gap-1.5">
                  {["pending", "running", "paused"].includes(migration.status) && (
                    <>
                      <AdminButton
                        size="sm"
                        variant="ghost"
                        disabled={busy === `run-${migration.id}`}
                        onClick={() => void migrationAction(migration, "run")}
                      >
                        {busy === `run-${migration.id}` ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <RefreshCw size={12} />
                        )}
                        Run batch
                      </AdminButton>
                      <AdminButton
                        size="sm"
                        variant="danger"
                        disabled={busy === `cancel-${migration.id}`}
                        onClick={() => void migrationAction(migration, "cancel")}
                      >
                        <X size={12} /> Cancel
                      </AdminButton>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </AdminCard>
    </div>
  );
}
