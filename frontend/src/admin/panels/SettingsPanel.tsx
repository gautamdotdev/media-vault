import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Clock, Database, HardDrive, Loader2, MonitorSmartphone, RefreshCw, Settings2, ShieldCheck, Timer, Trash2 } from "lucide-react";
import { API_BASE, configureApiEndpoints, setMaxUploadFileBytes } from "@/lib/api";
import { getAdminSnapshot, subscribeAdminSession } from "../adminSession";
import { getAdminCacheStats } from "../adminCache";
import { formatBytes, formatDuration, formatRelative } from "../format";
import { adminApi, type AdminStorageSettings } from "../adminApi";
import {
  clearAdminConsoleCache,
  clearAppCache,
  formatCacheSize,
  getCacheReport,
  hardReload,
  type CacheReport,
} from "@/lib/cacheManager";
import { AdminBadge, AdminButton, AdminCard, AdminError, AdminField, AdminInput } from "../components/AdminUI";
import { useAdminConsole } from "../adminContext";

export function SettingsPanel() {
  const session = useSyncExternalStore(
    subscribeAdminSession,
    getAdminSnapshot,
    getAdminSnapshot,
  );
  const { notify } = useAdminConsole();

  const [report, setReport] = useState<CacheReport | null>(null);
  const [consoleCache, setConsoleCache] = useState(() => getAdminCacheStats());
  const [busy, setBusy] = useState<"console" | "media" | "reload" | null>(null);
  const [storageSettings, setStorageSettings] = useState<AdminStorageSettings | null>(null);
  const [storageSettingsLoading, setStorageSettingsLoading] = useState(true);
  const [storageSettingsError, setStorageSettingsError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setReport(await getCacheReport());
    setConsoleCache(getAdminCacheStats());
  }, []);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([getCacheReport(), Promise.resolve(getAdminCacheStats())]).then(
      ([nextReport, nextStats]) => {
        if (cancelled) return;
        setReport(nextReport);
        setConsoleCache(nextStats);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void adminApi
      .getStorageSettings()
      .then((settings) => {
        if (active) setStorageSettings(settings);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setStorageSettingsError(
            loadError instanceof Error ? loadError.message : "Could not load admin settings",
          );
        }
      })
      .finally(() => {
        if (active) setStorageSettingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const remaining = session.expiresAt ? Date.parse(session.expiresAt) - now : null;

  const clearConsole = async () => {
    setBusy("console");
    await clearAdminConsoleCache();
    setConsoleCache(getAdminCacheStats());
    setBusy(null);
    notify("Console cache cleared", "success");
  };

  const clearMedia = async () => {
    setBusy("media");
    const result = await clearAppCache();
    await refresh();
    setBusy(null);
    notify(
      result.deletedCaches.length > 0
        ? `Cleared ${result.deletedCaches.length} cache bucket(s)`
        : "Cache was already empty",
      "success",
    );
  };

  const reload = async () => {
    if (
      !window.confirm(
        "Clearing cache and reloading signs you out of the admin console (the session is memory-only). Continue?",
      )
    ) {
      return;
    }
    setBusy("reload");
    await hardReload();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-sm font-semibold text-vault-text">Settings</h1>
        <p className="mt-0.5 text-[11px] leading-relaxed text-vault-muted">
          API routing, rate limits, session details, and local device maintenance.
        </p>
      </div>

      <AdminCard title="Admin session" description="Management is intentionally memory-only.">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Administrator</dt>
            <dd className="mt-1 text-xs font-medium text-vault-text">
              {session.admin?.name || "Administrator"}
            </dd>
            <dd className="break-all font-mono text-[10px] text-vault-muted">{session.admin?.vaultId}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Idle expiry</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-xs text-vault-text">
              <Clock size={13} className="text-vault-muted" />
              {remaining !== null && remaining > 0 ? formatDuration(remaining) : "expired"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Absolute expiry</dt>
            <dd className="mt-1 text-xs text-vault-text">
              {session.absoluteExpiresAt ? formatRelative(session.absoluteExpiresAt) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Re-auth window</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-xs text-vault-text">
              <Timer size={13} className="text-vault-muted" />
              {session.reauthTtlSeconds}s per destructive action
            </dd>
          </div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-vault-border pt-3">
          <AdminBadge tone="success">
            <ShieldCheck size={11} className="mr-1" /> memory only
          </AdminBadge>
          <AdminBadge tone="muted">rotation before idle expiry</AdminBadge>
          <AdminBadge tone="muted">server-side revocation</AdminBadge>
        </div>
      </AdminCard>

      {storageSettingsLoading && (
        <AdminCard title="Server settings" description="Loading shared settings…">
          <Loader2 size={14} className="animate-spin text-vault-muted" />
        </AdminCard>
      )}
      {storageSettingsError && <AdminError>{storageSettingsError}</AdminError>}
      {storageSettings && (
        <>
          <ApiServerSettings settings={storageSettings} />
          <RateLimitSettings settings={storageSettings} />
          <UploadSizeSettings settings={storageSettings} />
        </>
      )}

      <AdminCard
        title="Cache & local data"
        description="Cached responses make panels open instantly. Clear them if data looks stale."
        actions={
          <AdminButton size="sm" variant="ghost" onClick={() => void refresh()}>
            <RefreshCw size={12} /> Refresh
          </AdminButton>
        }
      >
        <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
          <CacheMetric label="Console data" value={`${consoleCache.entries} item(s)`} icon={<Database size={13} />} />
          <CacheMetric label="Cached files" value={report ? String(report.cacheEntries) : "—"} icon={<HardDrive size={13} />} />
          <CacheMetric label="Device usage" value={report ? formatCacheSize(report.usageBytes) : "—"} icon={<Database size={13} />} />
          <CacheMetric label="Quota" value={report ? formatCacheSize(report.quotaBytes) : "—"} icon={<HardDrive size={13} />} />
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <AdminButton
            variant="secondary"
            className="justify-center"
            disabled={busy !== null || consoleCache.entries === 0}
            onClick={() => void clearConsole()}
          >
            {busy === "console" ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            Clear console cache
          </AdminButton>
          <AdminButton
            variant="secondary"
            className="justify-center"
            disabled={busy !== null}
            onClick={() => void clearMedia()}
          >
            {busy === "media" ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            Clear cached media
          </AdminButton>
          <AdminButton
            variant="danger"
            className="justify-center"
            disabled={busy !== null}
            onClick={() => void reload()}
          >
            {busy === "reload" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            Clear &amp; hard reload
          </AdminButton>
        </div>

        <p className="mt-3 text-[10px] leading-relaxed text-vault-muted">
          Console cache holds responses for this session only. Clearing media removes cached
          thumbnails and old build files; vault data on the server is untouched. A hard reload also
          signs you out, because the admin token lives in memory.
        </p>
      </AdminCard>

      <AdminCard
        title="Device"
        description="The console is a PWA. Add it to your home screen for a full-screen, app-like window."
      >
        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-vault-muted">
          <MonitorSmartphone size={14} className="mt-0.5 flex-shrink-0" />
          On iOS use Safari → Share → Add to Home Screen. On Android use Chrome → menu →
          Install app. Refreshing the page signs you out by design, so use the in-app
          navigation instead of reloading.
        </p>
      </AdminCard>
    </div>
  );
}

function ApiServerSettings({ settings }: { settings: AdminStorageSettings }) {
  const { runDestructive, notify } = useAdminConsole();
  const [serverUrls, setServerUrls] = useState({
    primary: settings.primaryServerUrl || API_BASE,
    secondary: settings.secondaryServerUrl || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const primaryServerUrl = serverUrls.primary.trim() || API_BASE || null;
    const secondaryServerUrl = serverUrls.secondary.trim() || null;
    setBusy(true);
    setError(null);
    try {
      await runDestructive(() =>
        adminApi.updateStorageSettings({ primaryServerUrl, secondaryServerUrl }),
      );
      configureApiEndpoints({ primaryServerUrl, secondaryServerUrl });
      setServerUrls({
        primary: primaryServerUrl || API_BASE,
        secondary: secondaryServerUrl || "",
      });
      notify("API server URLs saved", "success");
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : "Could not save API server URLs";
      setError(message);
      notify(message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminCard
      title="API server URLs"
      description="The build-time .env URL is the primary server by default. Enter another URL as primary to use it first; the .env URL remains the final fallback."
    >
      {error && <AdminError>{error}</AdminError>}
      <form onSubmit={(event) => void save(event)} className="grid gap-3 sm:grid-cols-2">
        <AdminField label="Primary server URL">
          <AdminInput
            type="url"
            value={serverUrls.primary}
            onChange={(event) => setServerUrls({ ...serverUrls, primary: event.target.value })}
            placeholder="https://api.example.com"
          />
        </AdminField>
        <AdminField label="Secondary server URL">
          <AdminInput
            type="url"
            value={serverUrls.secondary}
            onChange={(event) => setServerUrls({ ...serverUrls, secondary: event.target.value })}
            placeholder="https://api-backup.example.com"
          />
        </AdminField>
        <div className="text-xs text-vault-muted sm:col-span-2">
          Build-time .env URL: {API_BASE || "same origin"} (default primary and final fallback)
        </div>
        <div className="sm:col-span-2">
          <AdminButton type="submit" size="sm" disabled={busy}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Settings2 size={13} />}
            {busy ? "Saving server URLs" : "Save server URLs"}
          </AdminButton>
        </div>
      </form>
    </AdminCard>
  );
}

type RateLimitValues = AdminStorageSettings["rateLimits"];

function RateLimitSettings({ settings }: { settings: AdminStorageSettings }) {
  const { runDestructive, notify } = useAdminConsole();
  const [values, setValues] = useState<RateLimitValues>({
    general: settings.rateLimits?.general ?? 300,
    access: settings.rateLimits?.access ?? 10,
    sensitive: settings.rateLimits?.sensitive ?? 30,
    vault: settings.rateLimits?.vault ?? 120,
    uploadJob: settings.rateLimits?.uploadJob ?? 60,
    admin: settings.rateLimits?.admin ?? 20,
  });
  const [exemptIds, setExemptIds] = useState((settings.rateLimitExemptVaultIds || []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rateLimitExemptVaultIds = [...new Set(
      exemptIds.split(/[\s,]+/).map((value) => value.trim()).filter(Boolean),
    )];
    setBusy(true);
    setError(null);
    try {
      await runDestructive(() =>
        adminApi.updateStorageSettings({ rateLimits: values, rateLimitExemptVaultIds }),
      );
      notify("Rate limit settings saved", "success");
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : "Could not save rate limit settings";
      setError(message);
      notify(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const fields: Array<{ key: keyof RateLimitValues; label: string; window: string }> = [
    { key: "general", label: "General API requests (per IP)", window: "15 minutes" },
    { key: "access", label: "Vault unlock and recovery (per IP)", window: "15 minutes" },
    { key: "sensitive", label: "Sensitive vault actions", window: "15 minutes" },
    { key: "vault", label: "Authenticated vault requests", window: "1 minute" },
    { key: "uploadJob", label: "Upload job requests", window: "1 minute" },
    { key: "admin", label: "Admin authentication attempts (per IP)", window: "15 minutes" },
  ];

  return (
    <AdminCard
      title="Rate limiting"
      description="Defaults match the current limits. Changes apply dynamically (within a few seconds) without restarting the server."
    >
      {error && <AdminError>{error}</AdminError>}
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((field) => (
            <AdminField key={field.key} label={field.label} hint={`Requests per ${field.window}`}>
              <AdminInput
                type="number"
                min={1}
                max={100000}
                required
                value={values[field.key]}
                onChange={(event) =>
                  setValues({ ...values, [field.key]: Number(event.target.value) })
                }
              />
            </AdminField>
          ))}
        </div>
        <AdminField
          label="Vault IDs exempt from vault-scoped limits"
          hint="One vault ID per line or comma-separated. Exemptions apply only after a valid vault session; shared IP limits and unlock/recovery limits still apply."
        >
          <textarea
            value={exemptIds}
            onChange={(event) => setExemptIds(event.target.value)}
            rows={4}
            placeholder={"VAULT-ABCD-1234\nVAULT-WXYZ-5678"}
            className="min-h-24 w-full border border-vault-border bg-vault-bg px-3 py-2 font-mono text-xs text-vault-text outline-none focus:border-vault-muted"
          />
        </AdminField>
        <AdminButton type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Settings2 size={13} />}
          {busy ? "Saving rate limits" : "Save rate limits"}
        </AdminButton>
      </form>
    </AdminCard>
  );
}

function UploadSizeSettings({ settings }: { settings: AdminStorageSettings }) {
  const { runDestructive, notify } = useAdminConsole();
  const [maxBytes, setMaxBytes] = useState(settings.maxUploadFileBytes);
  const defaultBytes = settings.defaultMaxUploadFileBytes;
  const vpsEnabled = settings.vpsEnabled;
  const [useEnvironmentDefault, setUseEnvironmentDefault] = useState(
    settings.uploadMaxFileBytesOverride === null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const uploadMaxFileBytesOverride = useEnvironmentDefault
      ? null
      : Math.round(maxBytes);
    setBusy(true);
    setError(null);
    try {
      const settings = await runDestructive(() =>
        adminApi.updateStorageSettings({ uploadMaxFileBytesOverride }),
      );
      setMaxBytes(settings.maxUploadFileBytes);
      setMaxUploadFileBytes(settings.maxUploadFileBytes);
      notify("Upload size limit saved", "success");
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : "Could not save upload size limit";
      setError(message);
      notify(message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminCard
      title="Upload size limit"
      description="Sets the maximum size for each file. The environment default is 500 MiB normally and 5 GiB when VPS=true."
    >
      {error && <AdminError>{error}</AdminError>}
      <form onSubmit={(event) => void save(event)} className="space-y-3">
        <label className="flex items-center gap-2 text-xs text-vault-text">
          <input
            type="checkbox"
            checked={useEnvironmentDefault}
            onChange={(event) => setUseEnvironmentDefault(event.target.checked)}
            className="accent-vault-accent"
          />
          Use environment default{vpsEnabled ? " (VPS enabled)" : ""}
        </label>
        <AdminField
          label="Maximum file size (MiB)"
          hint={`Current effective limit: ${formatBytes(useEnvironmentDefault ? defaultBytes : maxBytes)}. Hard maximum: 5 GiB.`}
        >
          <AdminInput
            type="number"
            min={1}
            max={5120}
            step={1}
            required
            disabled={useEnvironmentDefault}
            value={Math.round(maxBytes / (1024 * 1024))}
            onChange={(event) => setMaxBytes(Number(event.target.value) * 1024 * 1024)}
          />
        </AdminField>
        <AdminButton type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Settings2 size={13} />}
          {busy ? "Saving upload limit" : "Save upload limit"}
        </AdminButton>
      </form>
    </AdminCard>
  );
}

function CacheMetric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="border border-vault-border bg-vault-bg px-2.5 py-2">
      <p className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-vault-muted">
        {icon} {label}
      </p>
      <p className="mt-1 truncate text-xs font-medium text-vault-text">{value}</p>
    </div>
  );
}
