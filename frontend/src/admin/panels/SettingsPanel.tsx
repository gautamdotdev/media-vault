import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Clock, Database, HardDrive, Loader2, MonitorSmartphone, RefreshCw, ShieldCheck, Timer, Trash2 } from "lucide-react";
import { getAdminSnapshot, subscribeAdminSession } from "../adminSession";
import { getAdminCacheStats } from "../adminCache";
import { formatDuration, formatRelative } from "../format";
import {
  clearAdminConsoleCache,
  clearAppCache,
  formatCacheSize,
  getCacheReport,
  hardReload,
  type CacheReport,
} from "@/lib/cacheManager";
import { AdminBadge, AdminButton, AdminCard } from "../components/AdminUI";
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
          Session details and local device maintenance for this console.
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
