import { useState } from "react";
import { Activity, Ban, Loader2, RefreshCw, Zap } from "lucide-react";
import type { UploadJob } from "@/lib/api";
import { adminApi } from "../adminApi";
import { useAdminConsole } from "../adminContext";
import { formatBytes, formatRelative, shortId } from "../format";
import { adminErrorMessage, useAdminData } from "../useAdminData";
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminEmpty,
  AdminError,
  AdminInput,
  AdminLoading,
  AdminPagination,
  AdminSelect,
  statusTone,
} from "../components/AdminUI";

const ACTIVE_STATUSES = "created,uploading,retrying,stalled,uploaded,finalizing";

export function JobsPanel() {
  const { runDestructive, notify } = useAdminConsole();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("active");
  const [vaultId, setVaultId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sweepResult, setSweepResult] = useState<string | null>(null);

  const { data, loading, error, reload } = useAdminData(
    "jobs",
    () =>
      adminApi.listJobs({
        page,
        limit: 25,
        vaultId: vaultId.trim() || undefined,
        status:
          status === "all"
            ? undefined
            : status === "active"
              ? ACTIVE_STATUSES
              : status === "cancelled"
                ? "cancelled,expired"
                : status,
      }),
    [page, status, vaultId],
  );

  const cancel = async (job: UploadJob) => {
    if (!window.confirm(`Cancel upload job ${job.jobId}? Partial Cloudinary data is left for the sweeper.`)) {
      return;
    }
    setBusy(job.jobId);
    setActionError(null);
    try {
      await runDestructive(() => adminApi.cancelJob(job.jobId));
      notify("Upload job cancelled", "success");
      await reload();
    } catch (cancelError) {
      setActionError(adminErrorMessage(cancelError));
    } finally {
      setBusy(null);
    }
  };

  const sweep = async () => {
    setSweeping(true);
    setActionError(null);
    setSweepResult(null);
    try {
      const summary = await adminApi.runSweep();
      setSweepResult(JSON.stringify(summary, null, 2));
      notify("Sweeper run completed", "success");
      await reload();
    } catch (sweepError) {
      setActionError(adminErrorMessage(sweepError));
    } finally {
      setSweeping(false);
    }
  };

  const jobs = data?.jobs ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Upload jobs</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Server-tracked Upload v2 jobs. The sweeper finalizes completed uploads and expires stale
            jobs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AdminButton size="sm" onClick={() => void reload()} disabled={loading}>
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </AdminButton>
          <AdminButton size="sm" onClick={() => void sweep()} disabled={sweeping}>
            {sweeping ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />} Run sweeper
          </AdminButton>
        </div>
      </div>

      {(error || actionError) && <AdminError>{actionError || error}</AdminError>}

      {sweepResult && (
        <AdminCard title="Sweeper summary" bodyClassName="p-0">
          <pre className="max-h-64 overflow-auto p-4 text-[10px] leading-relaxed text-vault-muted">
            {sweepResult}
          </pre>
        </AdminCard>
      )}

      <AdminCard bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-vault-border p-3">
          <AdminSelect
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value);
            }}
            className="w-full sm:w-auto"
          >
            <option value="active">Active</option>
            <option value="failed">Failed</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled / expired</option>
            <option value="all">All statuses</option>
          </AdminSelect>
          <AdminInput
            value={vaultId}
            onChange={(event) => {
              setPage(1);
              setVaultId(event.target.value);
            }}
            placeholder="Filter by vault ID"
            spellCheck={false}
            className="w-full sm:max-w-[220px]"
          />
          <span className="ml-auto flex items-center gap-1.5 text-[10px] text-vault-muted">
            <Activity size={12} /> {data?.pagination.total ?? 0} job(s)
          </span>
        </div>

        {loading && !data ? (
          <AdminLoading label="Loading upload jobs…" />
        ) : jobs.length === 0 ? (
          <AdminEmpty>No upload jobs match this filter.</AdminEmpty>
        ) : (
          <>
            <div className="divide-y divide-vault-border md:hidden">
              {jobs.map((job) => {
                const pct =
                  job.fileSize > 0
                    ? Math.min(100, Math.round((job.bytesUploaded / job.fileSize) * 100))
                    : job.status === "completed"
                      ? 100
                      : 0;
                const active = ACTIVE_STATUSES.split(",").includes(job.status);
                return (
                  <div key={job.jobId} className="px-3 py-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-vault-text">{job.fileName}</p>
                        <p className="truncate font-mono text-[10px] text-vault-muted">
                          {job.vaultId} · {shortId(job.jobId)}
                        </p>
                      </div>
                      <AdminBadge tone={statusTone(job.status)}>{job.status}</AdminBadge>
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 bg-vault-elevated">
                        <div className="h-full bg-vault-success" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[10px] text-vault-muted">{pct}%</span>
                    </div>
                    <p className="mt-1 text-[10px] text-vault-muted">
                      {formatBytes(job.bytesUploaded)} / {formatBytes(job.fileSize)} ·{" "}
                      {job.storageAccountKey} · attempt {job.attempts} · {formatRelative(job.updatedAt)}
                    </p>
                    {job.lastError?.message && (
                      <p className="mt-1 text-[10px] leading-relaxed text-vault-danger">
                        {job.lastError.message}
                      </p>
                    )}
                    {active && (
                      <AdminButton
                        size="sm"
                        variant="danger"
                        className="mt-2"
                        disabled={busy === job.jobId}
                        onClick={() => void cancel(job)}
                      >
                        {busy === job.jobId ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Ban size={12} />
                        )}
                        Cancel
                      </AdminButton>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[920px] text-left text-[11px]">
              <thead className="border-b border-vault-border text-[10px] uppercase tracking-wider text-vault-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">File</th>
                  <th className="px-3 py-2 font-medium">Vault</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Progress</th>
                  <th className="px-3 py-2 font-medium">Storage</th>
                  <th className="px-3 py-2 font-medium">Attempts</th>
                  <th className="px-3 py-2 font-medium">Updated</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-vault-border">
                {jobs.map((job) => {
                  const pct =
                    job.fileSize > 0
                      ? Math.min(100, Math.round((job.bytesUploaded / job.fileSize) * 100))
                      : job.status === "completed"
                        ? 100
                        : 0;
                  const active = ACTIVE_STATUSES.split(",").includes(job.status);
                  return (
                    <tr key={job.jobId} className="hover:bg-vault-elevated/40">
                      <td className="px-3 py-2.5">
                        <p className="max-w-[240px] truncate font-medium text-vault-text">{job.fileName}</p>
                        <p className="font-mono text-[10px] text-vault-muted">
                          {shortId(job.jobId)} · {job.chunked ? `${job.totalChunks} chunks` : "single"}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[10px] text-vault-muted">{job.vaultId}</td>
                      <td className="px-3 py-2.5">
                        <AdminBadge tone={statusTone(job.status)}>{job.status}</AdminBadge>
                        {job.lastError?.message && (
                          <p
                            className="mt-1 max-w-[200px] truncate text-[10px] text-vault-danger"
                            title={job.lastError.message}
                          >
                            {job.lastError.message}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 bg-vault-elevated">
                            <div className="h-full bg-vault-success" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[10px] text-vault-muted">{pct}%</span>
                        </div>
                        <p className="mt-1 text-[10px] text-vault-muted">
                          {formatBytes(job.bytesUploaded)} / {formatBytes(job.fileSize)}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[10px] text-vault-muted">
                        {job.storageAccountKey}
                      </td>
                      <td className="px-3 py-2.5 text-vault-muted">
                        {job.attempts} · retry {job.autoRetryRound}
                      </td>
                      <td className="px-3 py-2.5 text-vault-muted">{formatRelative(job.updatedAt)}</td>
                      <td className="px-3 py-2.5">
                        {active && (
                          <AdminButton
                            size="sm"
                            variant="danger"
                            disabled={busy === job.jobId}
                            onClick={() => void cancel(job)}
                          >
                            {busy === job.jobId ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Ban size={12} />
                            )}
                            Cancel
                          </AdminButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        <AdminPagination pagination={data?.pagination ?? null} onPage={setPage} disabled={loading} />
      </AdminCard>
    </div>
  );
}
