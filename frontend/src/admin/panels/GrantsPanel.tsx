import { useState } from "react";
import { Loader2, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import type { ArchiveGrant } from "@/lib/api";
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
  AdminInput,
  AdminLoading,
  AdminPagination,
  AdminSelect,
  statusTone,
} from "../components/AdminUI";

export function GrantsPanel() {
  const [page, setPage] = useState(1);
  const [active, setActive] = useState<"true" | "false" | "all">("true");
  const [vaultId, setVaultId] = useState("");

  const { data, loading, error, reload } = useAdminData(
    "grants",
    () =>
      adminApi.listGrants({
        page,
        limit: 25,
        active,
        vaultId: vaultId.trim() || undefined,
      }),
    [page, active, vaultId],
  );

  const grants = data?.grants ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Archive grants</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Revoking a grant immediately stops new signed-URL access.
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
            value={active}
            onChange={(event) => {
              setPage(1);
              setActive(event.target.value as typeof active);
            }}
            className="w-full sm:w-auto"
          >
            <option value="true">Active</option>
            <option value="false">Expired / revoked</option>
            <option value="all">All grants</option>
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
            {data?.pagination.total ?? 0} grant(s)
          </span>
        </div>

        {loading && !data ? (
          <AdminLoading label="Loading grants…" />
        ) : grants.length === 0 ? (
          <AdminEmpty>No archive grants match this filter.</AdminEmpty>
        ) : (
          <div className="divide-y divide-vault-border">
            {grants.map((grant) => (
              <GrantRow key={grant.id} grant={grant} onChanged={reload} />
            ))}
          </div>
        )}
        <AdminPagination pagination={data?.pagination ?? null} onPage={setPage} disabled={loading} />
      </AdminCard>
    </div>
  );
}

function GrantRow({ grant, onChanged }: { grant: ArchiveGrant; onChanged: () => Promise<void> }) {
  const { runDestructive, notify } = useAdminConsole();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revoked = Boolean(grant.revokedAt);
  const expired = new Date(grant.expiresAt).getTime() <= Date.now();
  const state = revoked ? "revoked" : expired ? "expired" : "active";

  const revoke = async () => {
    if (!window.confirm("Revoke this archive grant? Signed URLs already issued may remain valid until they expire.")) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runDestructive(() => adminApi.revokeGrant(grant.id));
      notify("Grant revoked", "success");
      await onChanged();
    } catch (revokeError) {
      setError(adminErrorMessage(revokeError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck size={14} className="text-vault-muted" />
        <span className="font-mono text-[11px] text-vault-text">{grant.vaultId}</span>
        <AdminBadge tone={statusTone(state)}>{state}</AdminBadge>
        <span className="text-[10px] text-vault-muted">
          {grant.all ? "All archived items" : `${grant.archivedIds.length} item(s)`} ·{" "}
          {grant.allowDownload ? "view + download" : grant.allowView ? "view only" : "no access"}
        </span>
        <span className="ml-auto text-[10px] text-vault-muted">
          {formatDate(grant.startsAt)} → {formatDate(grant.expiresAt)}
        </span>
      </div>
      <p className="mt-1.5 text-[10px] text-vault-muted">
        {grant.accessCount} access(es) · last {grant.lastAccessAt ? formatRelative(grant.lastAccessAt) : "never"} ·
        created {formatRelative(grant.startsAt)}
        {grant.requestId ? ` · request ${grant.requestId}` : ""}
      </p>
      {error && <div className="mt-2"><AdminError>{error}</AdminError></div>}
      {!revoked && (
        <div className="mt-2">
          <AdminButton size="sm" variant="danger" onClick={() => void revoke()} disabled={busy}>
            {busy ? <Loader2 size={12} className="animate-spin" /> : <ShieldOff size={12} />}
            Revoke grant
          </AdminButton>
        </div>
      )}
    </div>
  );
}
