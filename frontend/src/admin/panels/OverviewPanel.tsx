import { useState } from "react";
import {
  Activity,
  Archive,
  CheckCircle2,
  Clock,
  Database,
  HardDrive,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MoreHorizontal,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { adminApi } from "../adminApi";
import { formatBytes, formatDate, formatRelative } from "../format";
import { useAdminData } from "../useAdminData";
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminError,
  AdminStat,
  UsageBar,
  statusTone,
} from "../components/AdminUI";

export function OverviewPanel() {
  const [refreshing, setRefreshing] = useState(false);
  const { data, loading, error, reload } = useAdminData(
    "overview",
    async () => {
      const [overview, health] = await Promise.all([
        adminApi.getOverview(),
        adminApi.getHealth().catch(() => null),
      ]);
      return { overview, health };
    },
    [],
  );

  const refresh = async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  };

  if (loading && !data) return <AdminLoading label="Loading overview…" />;
  if (error && !data) return <AdminError>{error}</AdminError>;
  if (!data) return null;

  const { overview, health } = data;
  const { stats } = overview;
  const activeJobs = Object.entries(overview.jobs).filter(([status]) =>
    ["created", "uploading", "retrying", "stalled", "uploaded", "finalizing"].includes(status),
  );
  const activeJobCount = activeJobs.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Overview</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Generated {formatRelative(stats.generatedAt)} · all actions are audited
          </p>
        </div>
        <AdminButton size="sm" onClick={() => void refresh()} disabled={refreshing}>
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} /> Refresh
        </AdminButton>
      </div>

      {error && <AdminError>{error}</AdminError>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminStat
          label="Active vaults"
          value={stats.counts.activeVaults}
          sub={`${stats.counts.vaults} total · ${stats.counts.archivedVaults} destroyed`}
        />
        <AdminStat
          label="Trash items"
          value={stats.trashItems}
          sub={`${formatBytes(overview.deletedMedia.bytes)} retained`}
        />
        <AdminStat
          label="Deleted media"
          value={overview.deletedMedia.count}
          sub={`${formatBytes(overview.deletedMedia.bytes)} · ${overview.deletedMedia.keptFiles} kept`}
        />
        <AdminStat
          label="Pending requests"
          value={overview.archive.pendingRequests}
          tone={overview.archive.pendingRequests > 0 ? "warning" : "default"}
          sub={`${overview.archive.pendingMoves} archive move(s) pending`}
        />
        <AdminStat
          label="Live uploads"
          value={activeJobCount}
          sub={`${stats.counts.failedJobs} failed · ${stats.counts.completedJobs} completed`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <AdminCard
          title="Storage pool"
          description="Uploads are routed by the configured strategy. The env account is always present."
          actions={
            <AdminButton size="sm" variant="ghost" onClick={() => void refresh()}>
              <RefreshCw size={12} /> Reload
            </AdminButton>
          }
          bodyClassName="p-0"
        >
          <div className="divide-y divide-vault-border">
            {overview.accounts.map((account) => (
              <div key={account.key} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <HardDrive size={14} className="text-vault-muted" />
                  <span className="text-xs font-medium text-vault-text">{account.label}</span>
                  <AdminBadge tone={statusTone(account.status)}>{account.status}</AdminBadge>
                  <span className="ml-auto text-[10px] text-vault-muted">
                    {account.usagePct !== null ? `${account.usagePct}%` : "no cap"}
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-vault-muted">
                  {account.cloudName} · {account.key} · {account.source}
                </p>
                <div className="mt-2">
                  <UsageBar used={account.usedBytes} total={account.capacityBytes} />
                </div>
                <p className="mt-1.5 text-[10px] text-vault-muted">
                  {formatBytes(account.usedBytes)} used
                  {account.capacityBytes ? ` of ${formatBytes(account.capacityBytes)}` : ""} ·{" "}
                  {account.assetCount} assets · {formatBytes(account.archivedBytes)} archived
                </p>
              </div>
            ))}
          </div>
        </AdminCard>

        <AdminCard title="Database" description="MongoDB is used for metadata only; media bytes stay in Cloudinary.">
          <div className="grid grid-cols-2 gap-3">
            <AdminStat
              label="Mongo storage"
              value={formatBytes(stats.database.storageSize)}
              sub={
                stats.database.limitBytes
                  ? `${stats.database.usagePct ?? 0}% of ${formatBytes(stats.database.limitBytes)}`
                  : "No limit configured"
              }
              tone={
                stats.database.usagePct !== null && stats.database.usagePct >= 85 ? "warning" : "default"
              }
            />
            <AdminStat
              label="Index size"
              value={formatBytes(stats.database.indexSize)}
              sub={`${stats.database.collections} collections`}
            />
            <AdminStat
              label="Cloudinary tracked"
              value={formatBytes(stats.storage.totalBytes)}
              sub={`${stats.storage.accounts} storage account(s)`}
            />
            <AdminStat
              label="Admin sessions"
              value={stats.counts.adminSessions}
              sub={`${stats.counts.auditEntries} audit entries`}
            />
          </div>
          {stats.database.error && (
            <div className="mt-3">
              <AdminError>{stats.database.error}</AdminError>
            </div>
          )}
        </AdminCard>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <AdminCard title="Upload jobs" className="xl:col-span-1">
          {Object.keys(overview.jobs).length === 0 ? (
            <p className="text-xs text-vault-muted">No upload jobs recorded.</p>
          ) : (
            <div className="space-y-2">
              {Object.entries(overview.jobs)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([status, count]) => (
                  <div key={status} className="flex items-center justify-between gap-2">
                    <AdminBadge tone={statusTone(status)}>{status}</AdminBadge>
                    <span className="text-xs text-vault-text">{count}</span>
                  </div>
                ))}
            </div>
          )}
          <div className="mt-4 space-y-1 border-t border-vault-border pt-3 text-[10px] text-vault-muted">
            <p>Job TTL: {overview.limits.uploadJobTtlHours}h</p>
            <p>Archive access max: {overview.limits.archiveAccessMaxDays} days</p>
          </div>
        </AdminCard>

        <AdminCard title="Account health" className="xl:col-span-1">
          {!health ? (
            <p className="text-xs text-vault-muted">Health check unavailable.</p>
          ) : (
            <div className="space-y-2">
              {health.accounts.map((account) => (
                <div key={account.key} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-vault-text">{account.label}</p>
                    <p className="text-[10px] text-vault-muted">{account.key}</p>
                  </div>
                  <AdminBadge tone={statusTone(account.health?.state || "unknown")}>
                    {account.health?.state || "unknown"}
                  </AdminBadge>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex items-center gap-2 border-t border-vault-border pt-3 text-[10px] text-vault-muted">
            <Activity size={12} /> Checked {formatRelative(health?.checkedAt)}
          </div>
        </AdminCard>

        <AdminCard title="Maintenance" className="xl:col-span-1">
          <div className="space-y-3 text-[11px] leading-relaxed text-vault-muted">
            <p className="flex items-start gap-2">
              <Archive size={13} className="mt-0.5 flex-shrink-0" />
              Deleting media archives it. No Cloudinary destroy call is ever made.
            </p>
            <p className="flex items-start gap-2">
              <ShieldCheck size={13} className="mt-0.5 flex-shrink-0" />
              Admin tokens live in memory only and are revocable server-side.
            </p>
            <p className="flex items-start gap-2">
              <Database size={13} className="mt-0.5 flex-shrink-0" />
              Cleanup removes expired sessions, challenges and old finished jobs only.
            </p>
            <p className="flex items-start gap-2">
              <Inbox size={13} className="mt-0.5 flex-shrink-0" />
              {overview.archive.pendingRequests} archive access request(s) awaiting a decision.
            </p>
            <p className="flex items-start gap-2">
              <Server size={13} className="mt-0.5 flex-shrink-0" />
              {stats.counts.activityLogs} vault activity entries.
            </p>
          </div>
        </AdminCard>

        <AdminCard title="Vault destruction & trash" className="xl:col-span-1">
          <div className="space-y-3 text-[11px] leading-relaxed text-vault-muted">
            <p className="flex items-start gap-2">
              <Trash2 size={13} className="mt-0.5 flex-shrink-0" />
              <strong>Trash retention:</strong> 30 days. Items in Trash can be restored before permanent deletion. "Delete now" permanently removes items.
            </p>
            <p className="flex items-start gap-2">
              <Trash2 size={13} className="mt-0.5 flex-shrink-0" />
              <strong>Vaults scheduled for destruction:</strong> {overview.vaults.scheduledDestruction}
            </p>
            <p className="flex items-start gap-2">
              <ShieldCheck size={13} className="mt-0.5 flex-shrink-0" />
              <strong>Active vaults:</strong> {overview.vaults.active} of {overview.vaults.total}
            </p>
            <p className="flex items-start gap-2">
              <HardDrive size={13} className="mt-0.5 flex-shrink-0" />
              <strong>Deleted media kept for admins:</strong> {overview.deletedMedia.keptFiles} files preserved in administrator archive
            </p>
          </div>
        </AdminCard>
      </div>

      <AdminCard title="Recent admin activity" bodyClassName="p-0">
        {overview.recentAudit.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-vault-muted">No admin activity yet.</p>
        ) : (
          <div className="divide-y divide-vault-border">
            {overview.recentAudit.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <span className="font-mono text-[10px] text-vault-text">{log.action}</span>
                <span className="text-[10px] text-vault-muted">
                  {log.target.type ? `${log.target.type}:${log.target.id || "—"}` : "—"}
                </span>
                <span className="ml-auto text-[10px] text-vault-muted">
                  {log.adminVaultId} · {formatDate(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </AdminCard>
    </div>
  );
}