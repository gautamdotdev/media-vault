import { useEffect, useState } from "react";
import { Check, Inbox, Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";
import type { ArchiveRequest } from "@/lib/api";
import { adminApi } from "../adminApi";
import { useAdminConsole } from "../adminContext";
import { formatDate, formatRelative } from "../format";
import { adminErrorMessage, useAdminData } from "../useAdminData";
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
  AdminTextarea,
  statusTone,
} from "../components/AdminUI";

export function RequestsPanel() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ArchiveRequest["status"] | "all">("pending");
  const [vaultId, setVaultId] = useState("");

  const { data, loading, error, reload } = useAdminData(
    "requests",
    () =>
      adminApi.listRequests({
        page,
        limit: 25,
        status,
        vaultId: vaultId.trim() || undefined,
      }),
    [page, status, vaultId],
  );

  const requests = data?.requests ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Archive access requests</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Approving creates a time-limited grant. Downloads are opt-in per grant.
          </p>
        </div>
        <AdminButton size="sm" onClick={() => void reload()} disabled={loading}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
        </AdminButton>
      </div>

      {error && <AdminError>{error}</AdminError>}

      <AdminCard bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-vault-border p-3">
          <AdminSelect
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value as typeof status);
            }}
            className="w-full sm:w-auto"
          >
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
            <option value="all">All</option>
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
          <span className="ml-auto text-[10px] text-vault-muted">
            {data?.pagination.total ?? 0} request(s)
          </span>
        </div>

        {loading && !data ? (
          <AdminLoading label="Loading requests…" />
        ) : requests.length === 0 ? (
          <AdminEmpty>No archive access requests match this filter.</AdminEmpty>
        ) : (
          <div className="divide-y divide-vault-border">
            {requests.map((request) => (
              <RequestRow key={request.id} request={request} onChanged={reload} />
            ))}
          </div>
        )}
        <AdminPagination pagination={data?.pagination ?? null} onPage={setPage} disabled={loading} />
      </AdminCard>
    </div>
  );
}

function RequestRow({
  request,
  onChanged,
}: {
  request: ArchiveRequest;
  onChanged: () => Promise<void>;
}) {
  const { runDestructive, notify } = useAdminConsole();
  const [open, setOpen] = useState(false);
  const [durationDays, setDurationDays] = useState("7");
  const [allowView, setAllowView] = useState(true);
  const [allowDownload, setAllowDownload] = useState(false);
  const [all, setAll] = useState(request.scope.type === "all");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAll(request.scope.type === "all");
  }, [request.id, request.scope.type]);

  const approve = async () => {
    setBusy("approve");
    setError(null);
    try {
      await runDestructive(() =>
        adminApi.approveRequest(request.id, {
          all,
          archivedIds: all ? [] : request.scope.archivedIds,
          allowView,
          allowDownload,
          durationDays: Number(durationDays) || 7,
          decisionNote: note.trim() || undefined,
        }),
      );
      notify("Archive access granted", "success");
      setOpen(false);
      await onChanged();
    } catch (approveError) {
      setError(adminErrorMessage(approveError));
    } finally {
      setBusy(null);
    }
  };

  const reject = async () => {
    const decisionNote = window.prompt("Optional note for the vault owner:", "") ?? undefined;
    if (decisionNote === undefined) return;
    setBusy("reject");
    setError(null);
    try {
      await runDestructive(() => adminApi.rejectRequest(request.id, decisionNote || undefined));
      notify("Request rejected", "success");
      await onChanged();
    } catch (rejectError) {
      setError(adminErrorMessage(rejectError));
    } finally {
      setBusy(null);
    }
  };

  const scopeLabel = request.scope.type === "all" ? "All archived items" : `${request.scope.archivedIds.length} selected item(s)`;

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Inbox size={14} className="text-vault-muted" />
        <span className="font-mono text-[11px] text-vault-text">{request.vaultId}</span>
        <AdminBadge tone={statusTone(request.status)}>{request.status}</AdminBadge>
        <span className="text-[10px] text-vault-muted">{scopeLabel}</span>
        <span className="ml-auto text-[10px] text-vault-muted">
          requested {formatRelative(request.createdAt)}
        </span>
      </div>
      {request.note && (
        <p className="mt-2 border-l border-vault-border pl-2 text-[11px] leading-relaxed text-vault-muted">
          “{request.note}”
        </p>
      )}
      {request.decisionNote && (
        <p className="mt-2 text-[10px] text-vault-muted">
          Decision: {request.decisionNote} · {formatDate(request.decidedAt)}
        </p>
      )}
      {error && <div className="mt-2"><AdminError>{error}</AdminError></div>}

      {request.status === "pending" && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <AdminButton size="sm" variant="primary" onClick={() => setOpen((current) => !current)}>
              <ShieldCheck size={12} /> {open ? "Hide decision" : "Review & approve"}
            </AdminButton>
            <AdminButton size="sm" variant="danger" onClick={() => void reject()} disabled={busy === "reject"}>
              {busy === "reject" ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
              Reject
            </AdminButton>
          </div>

          {open && (
            <div className="mt-3 grid gap-3 border-t border-vault-border pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <AdminField label="Duration (days)" hint="Capped by ARCHIVE_ACCESS_MAX_DAYS.">
                <AdminInput
                  type="number"
                  min={1}
                  value={durationDays}
                  onChange={(event) => setDurationDays(event.target.value)}
                />
              </AdminField>
              <AdminField label="Scope">
                <label className="flex h-[38px] items-center gap-2 border border-vault-border bg-vault-bg px-3 text-xs text-vault-text">
                  <input
                    type="checkbox"
                    checked={all}
                    disabled={request.scope.type !== "all" && request.scope.archivedIds.length === 0}
                    onChange={(event) => setAll(event.target.checked)}
                  />
                  All archived items
                </label>
              </AdminField>
              <AdminField label="Permissions">
                <div className="flex h-[38px] items-center gap-4 border border-vault-border bg-vault-bg px-3 text-xs text-vault-text">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={allowView} onChange={(event) => setAllowView(event.target.checked)} />
                    View
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={allowDownload}
                      onChange={(event) => setAllowDownload(event.target.checked)}
                    />
                    Download
                  </label>
                </div>
              </AdminField>
              <AdminField label="Decision note">
                <AdminTextarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Optional message to the owner"
                />
              </AdminField>
              <div className="flex items-end sm:col-span-2 lg:col-span-4">
                <AdminButton
                  size="sm"
                  variant="primary"
                  onClick={() => void approve()}
                  disabled={busy === "approve" || (!allowView && !allowDownload)}
                >
                  {busy === "approve" ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                  Approve & create grant
                </AdminButton>
              </div>
            </div>
          )}
        </div>
      )}

      {request.status === "approved" && request.grantId && (
        <p className="mt-2 text-[10px] text-vault-muted">Grant {request.grantId}</p>
      )}
    </div>
  );
}
