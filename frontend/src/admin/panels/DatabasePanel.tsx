import { useState } from "react";
import { Database, Eraser, HardDrive, Loader2, RefreshCw, Server } from "lucide-react";
import { adminApi } from "../adminApi";
import { useAdminConsole } from "../adminContext";
import { formatBytes, formatRelative } from "../format";
import { adminErrorMessage, useAdminData } from "../useAdminData";
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminError,
  AdminLoading,
  AdminStat,
  UsageBar,
} from "../components/AdminUI";

export function DatabasePanel() {
  const { runDestructive, notify } = useAdminConsole();
  const { data, loading, error, reload } = useAdminData("database", () => adminApi.getDbStats(), [], { ttl: 5 * 60_000 });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cleanupResult, setCleanupResult] = useState<Record<string, number> | null>(null);

  const cleanup = async () => {
    if (
      !window.confirm(
        "Remove expired admin sessions, expired WebAuthn challenges and old finished upload jobs? Media, vaults, archive records and audit logs are never touched.",
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const result = await runDestructive(() => adminApi.cleanupDb());
      setCleanupResult(result);
      notify("Ephemeral data cleaned up", "success");
      await reload();
    } catch (cleanupError) {
      setActionError(adminErrorMessage(cleanupError));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <AdminLoading label="Loading database stats…" />;
  if (!data) return error ? <AdminError>{error}</AdminError> : null;

  const { database, counts, storage } = data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Database</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Metadata only. Media bytes are stored in Cloudinary and archived media is retained.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AdminButton size="sm" onClick={() => void reload()} disabled={loading}>
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </AdminButton>
          <AdminButton size="sm" variant="danger" onClick={() => void cleanup()} disabled={busy}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Eraser size={13} />} Clean ephemeral data
          </AdminButton>
        </div>
      </div>

      {(error || actionError) && <AdminError>{actionError || error}</AdminError>}

      {cleanupResult && (
        <AdminCard title="Cleanup result">
          <div className="flex flex-wrap gap-4 text-[11px] text-vault-muted">
            <span>Admin sessions: {cleanupResult.adminSessions ?? 0}</span>
            <span>WebAuthn challenges: {cleanupResult.challenges ?? 0}</span>
            <span>Upload jobs: {cleanupResult.uploadJobs ?? 0}</span>
          </div>
        </AdminCard>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminStat
          label="Mongo storage"
          value={formatBytes(database.storageSize)}
          sub={database.limitBytes ? `of ${formatBytes(database.limitBytes)}` : "No limit configured"}
          tone={database.usagePct !== null && database.usagePct >= 85 ? "warning" : "default"}
        />
        <AdminStat label="Index size" value={formatBytes(database.indexSize)} sub={`${database.collections} collections`} />
        <AdminStat label="Data size" value={formatBytes(database.dataSize)} sub={`${database.objects} objects`} />
        <AdminStat
          label="Connection"
          value={database.connected ? "Connected" : "Offline"}
          sub={database.name || "unknown database"}
          tone={database.connected ? "success" : "danger"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <AdminCard title="Mongo usage" description="Tracked against MONGO_STORAGE_LIMIT_BYTES when configured.">
          <UsageBar used={database.storageSize + database.indexSize} total={database.limitBytes} />
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-vault-muted">
            <span>{formatBytes(database.storageSize + database.indexSize)} total</span>
            <span>{database.usagePct !== null ? `${database.usagePct}% used` : "no cap"}</span>
            <span>generated {formatRelative(data.generatedAt)}</span>
          </div>
          {database.error && <div className="mt-3"><AdminError>{database.error}</AdminError></div>}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-vault-border pt-3">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-vault-muted">Cloudinary tracked</p>
              <p className="mt-1 text-xs text-vault-text">{formatBytes(storage.totalBytes)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-vault-muted">Capacity</p>
              <p className="mt-1 text-xs text-vault-text">
                {storage.capacityBytes ? formatBytes(storage.capacityBytes) : "not set"}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-vault-muted">Live assets</p>
              <p className="mt-1 text-xs text-vault-text">{formatBytes(storage.liveBytes)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-vault-muted">Archived bytes</p>
              <p className="mt-1 text-xs text-vault-text">{formatBytes(storage.archivedBytes)}</p>
            </div>
          </div>
        </AdminCard>

        <AdminCard title="Collections" description="Row counts from the current database.">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] sm:grid-cols-3">
            <Count label="Vaults" value={counts.vaults} />
            <Count label="Active vaults" value={counts.activeVaults} />
            <Count label="Destroyed vaults" value={counts.archivedVaults} />
            <Count label="Upload jobs" value={counts.uploadJobs} />
            <Count label="Completed jobs" value={counts.completedJobs} />
            <Count label="Failed jobs" value={counts.failedJobs} />
            <Count label="Archived media" value={counts.archivedMedia} />
            <Count label="Archive requests" value={counts.archiveRequests} />
            <Count label="Pending requests" value={counts.pendingRequests} />
            <Count label="Admin sessions" value={counts.adminSessions} />
            <Count label="Audit entries" value={counts.auditEntries} />
            <Count label="Activity logs" value={counts.activityLogs} />
            <Count label="WebAuthn challenges" value={counts.challenges} />
            <Count label="Storage accounts" value={counts.storageAccounts} />
          </div>
        </AdminCard>
      </div>

      <AdminCard title="What cleanup never removes">
        <div className="flex flex-wrap gap-4 text-[11px] text-vault-muted">
          <span className="flex items-center gap-1.5"><Database size={13} /> Vaults and media metadata</span>
          <span className="flex items-center gap-1.5"><HardDrive size={13} /> Archived media records</span>
          <span className="flex items-center gap-1.5"><Server size={13} /> Admin audit logs</span>
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-vault-muted">
          Only expired admin sessions, expired WebAuthn challenges and finished upload jobs older than
          UPLOAD_JOB_TTL_HOURS are removed. No Cloudinary asset is ever destroyed.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <AdminBadge tone="success">archive-safe</AdminBadge>
          <AdminBadge tone="muted">no destroy calls</AdminBadge>
        </div>
      </AdminCard>
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-vault-muted">{label}</p>
      <p className="mt-0.5 text-xs font-medium text-vault-text">{value}</p>
    </div>
  );
}
