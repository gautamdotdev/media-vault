import { useEffect, useState } from "react";
import { RefreshCw, ScrollText, Search } from "lucide-react";
import { adminApi } from "../adminApi";
import { formatDate } from "../format";
import { useAdminData } from "../useAdminData";
import {
  AdminCard,
  AdminEmpty,
  AdminError,
  AdminInput,
  AdminLoading,
  AdminPagination,
} from "../components/AdminUI";

export function AuditPanel() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [actionQuery, setActionQuery] = useState("");
  const [adminVaultId, setAdminVaultId] = useState("");

  const { data, loading, error, reload } = useAdminData(
    "audit",
    () =>
      adminApi.getAudit({
        page,
        limit: 50,
        action: actionQuery.trim() || undefined,
        adminVaultId: adminVaultId.trim() || undefined,
      }),
    [page, actionQuery, adminVaultId],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setActionQuery(action.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [action]);

  const logs = data?.logs ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Admin audit log</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Every admin mutation, login, re-auth and destructive action is recorded. Secrets are never
            written to the log.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AdminRefresh loading={loading} onRefresh={() => void reload()} />
        </div>
      </div>

      {error && <AdminError>{error}</AdminError>}

      <AdminCard bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-vault-border p-3">
          <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted" />
            <AdminInput
              value={action}
              onChange={(event) => setAction(event.target.value)}
              placeholder="Filter by action, e.g. vault_destroyed"
              className="pl-9"
              spellCheck={false}
            />
          </div>
          <AdminInput
            value={adminVaultId}
            onChange={(event) => {
              setPage(1);
              setAdminVaultId(event.target.value);
            }}
            placeholder="Filter by admin vault ID"
            spellCheck={false}
            className="w-full sm:max-w-[220px]"
          />
          <span className="ml-auto flex items-center gap-1.5 text-[10px] text-vault-muted">
            <ScrollText size={12} /> {data?.pagination.total ?? 0} entries
          </span>
        </div>

        {loading && !data ? (
          <AdminLoading label="Loading audit log…" />
        ) : logs.length === 0 ? (
          <AdminEmpty>No audit entries match this filter.</AdminEmpty>
        ) : (
          <>
            <div className="divide-y divide-vault-border md:hidden">
              {logs.map((log) => (
                <div key={log.id} className="px-3 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate font-mono text-[11px] text-vault-text">{log.action}</p>
                    <span className="flex-shrink-0 text-[10px] text-vault-muted">
                      {formatDate(log.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[10px] text-vault-muted">
                    {log.adminVaultId} · {log.ip || "no ip"}
                  </p>
                  {log.target.type && (
                    <p className="mt-1 truncate text-[10px] text-vault-muted">
                      {log.target.type}:{log.target.id || "—"}
                    </p>
                  )}
                  {Object.keys(log.details).length > 0 && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[10px] text-vault-muted">Details</summary>
                      <pre className="mt-1 overflow-auto whitespace-pre-wrap break-words text-[10px] text-vault-muted">
                        {JSON.stringify(log.details, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] text-left text-[11px]">
              <thead className="border-b border-vault-border text-[10px] uppercase tracking-wider text-vault-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Time</th>
                  <th className="px-3 py-2 font-medium">Admin</th>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Target</th>
                  <th className="px-3 py-2 font-medium">IP</th>
                  <th className="px-3 py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-vault-border">
                {logs.map((log) => (
                  <tr key={log.id} className="align-top hover:bg-vault-elevated/40">
                    <td className="whitespace-nowrap px-3 py-2.5 text-vault-muted">{formatDate(log.createdAt)}</td>
                    <td className="px-3 py-2.5 font-mono text-[10px] text-vault-text">{log.adminVaultId}</td>
                    <td className="px-3 py-2.5 font-mono text-[10px] text-vault-text">{log.action}</td>
                    <td className="px-3 py-2.5 text-vault-muted">
                      {log.target.type ? `${log.target.type}:${log.target.id || "—"}` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-vault-muted">{log.ip || "—"}</td>
                    <td className="px-3 py-2.5">
                      {Object.keys(log.details).length ? (
                        <details>
                          <summary className="cursor-pointer text-[10px] text-vault-muted hover:text-vault-text">
                            View
                          </summary>
                          <pre className="mt-1 max-w-[320px] overflow-auto whitespace-pre-wrap break-words text-[10px] text-vault-muted">
                            {JSON.stringify(log.details, null, 2)}
                          </pre>
                        </details>
                      ) : (
                        <span className="text-vault-muted">—</span>
                      )}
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
    </div>
  );
}

function AdminRefresh({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }) {
  return (
    <button
      type="button"
      onClick={onRefresh}
      disabled={loading}
      className="inline-flex h-7 items-center gap-1.5 border border-vault-border px-2.5 text-[11px] font-medium text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
    >
      <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
    </button>
  );
}
