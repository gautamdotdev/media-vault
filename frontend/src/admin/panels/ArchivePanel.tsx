import { useEffect, useState } from "react";
import {
  Download,
  Eye,
  FileImage,
  FileVideo,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
} from "lucide-react";
import { adminApi, type AdminArchiveItem } from "../adminApi";
import { useAdminConsole } from "../adminContext";
import { formatBytes, formatDate, shortId } from "../format";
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

export function ArchivePanel() {
  const { runDestructive, notify } = useAdminConsole();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"archived" | "restored" | "all">("archived");
  const [moveState, setMoveState] = useState<"pending" | "moved" | "failed" | "all">("all");
  const [sort, setSort] = useState<"newest" | "oldest" | "largest">("newest");
  const [vaultId, setVaultId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, loading, error, reload } = useAdminData(
    "archive",
    () =>
      adminApi.listArchive({
        page,
        limit: 25,
        search: query,
        status,
        moveState,
        sort,
        vaultId: vaultId.trim() || undefined,
      }),
    [page, query, status, moveState, sort, vaultId],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const openItem = async (item: AdminArchiveItem, mode: "view" | "download") => {
    setBusy(`open-${item.id}`);
    setActionError(null);
    try {
      const access = await adminApi.getArchiveAccess(item.id, mode);
      if (mode === "download") {
        const anchor = document.createElement("a");
        anchor.href = access.url;
        anchor.download = item.name || "archived-media";
        anchor.rel = "noopener noreferrer";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } else {
        window.open(access.url, "_blank", "noopener,noreferrer");
      }
    } catch (openError) {
      setActionError(adminErrorMessage(openError));
    } finally {
      setBusy(null);
    }
  };

  const restore = async (item: AdminArchiveItem) => {
    if (
      !window.confirm(
        `Restore “${item.name}” into vault ${item.vaultId}? The archived copy is retained and marked restored.`,
      )
    ) {
      return;
    }
    setBusy(`restore-${item.id}`);
    setActionError(null);
    try {
      await runDestructive(() => adminApi.restoreArchiveItem(item.id));
      notify("Archived item restored", "success");
      await reload();
    } catch (restoreError) {
      setActionError(adminErrorMessage(restoreError));
    } finally {
      setBusy(null);
    }
  };

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-vault-text">Backup archive</h1>
          <p className="mt-0.5 text-[11px] text-vault-muted">
            Deleted media is retained here. Access uses short-lived signed Cloudinary URLs.
          </p>
        </div>
        <AdminButton size="sm" onClick={() => void reload()} disabled={loading}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
        </AdminButton>
      </div>

      {(error || actionError) && <AdminError>{actionError || error}</AdminError>}

      <AdminCard bodyClassName="p-0">
        <div className="grid gap-2 border-b border-vault-border p-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted" />
            <AdminInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search archived media…"
              className="pl-9"
            />
          </div>
          <AdminInput
            value={vaultId}
            onChange={(event) => {
              setPage(1);
              setVaultId(event.target.value);
            }}
            placeholder="Filter by vault ID"
            spellCheck={false}
          />
          <AdminSelect
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value as typeof status);
            }}
          >
            <option value="archived">Archived</option>
            <option value="restored">Restored</option>
            <option value="all">All statuses</option>
          </AdminSelect>
          <AdminSelect
            value={moveState}
            onChange={(event) => {
              setPage(1);
              setMoveState(event.target.value as typeof moveState);
            }}
          >
            <option value="all">All move states</option>
            <option value="moved">Moved</option>
            <option value="pending">Pending move</option>
            <option value="failed">Move failed</option>
          </AdminSelect>
          <AdminSelect
            value={sort}
            onChange={(event) => {
              setPage(1);
              setSort(event.target.value as typeof sort);
            }}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="largest">Largest first</option>
          </AdminSelect>
        </div>

        {loading && !data ? (
          <AdminLoading label="Loading archive…" />
        ) : items.length === 0 ? (
          <AdminEmpty>No archived items match this filter.</AdminEmpty>
        ) : (
          <>
            <div className="divide-y divide-vault-border md:hidden">
              {items.map((item) => (
                <div key={item.id} className="px-3 py-3">
                  <div className="flex items-start gap-2">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-muted">
                      {item.type === "video" ? <FileVideo size={14} /> : <FileImage size={14} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-vault-text">{item.name}</p>
                      <p className="truncate font-mono text-[10px] text-vault-muted">
                        {item.vaultName || item.vaultId} · {shortId(item.id)}
                      </p>
                    </div>
                    <AdminBadge tone={statusTone(item.status)}>{item.status}</AdminBadge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-vault-muted">
                    <span>{item.size || formatBytes(item.sizeBytes)}</span>
                    <span className="inline-flex items-center gap-1">
                      <AdminBadge tone={statusTone(item.moveState)}>{item.moveState}</AdminBadge>
                    </span>
                    <span>{item.storageAccountKey}</span>
                    <span>{formatDate(item.deletedAt)}</span>
                  </div>
                  {item.moveError && (
                    <p className="mt-1 text-[10px] leading-relaxed text-vault-danger">{item.moveError}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <AdminButton
                      size="sm"
                      variant="secondary"
                      disabled={busy === `open-${item.id}`}
                      onClick={() => void openItem(item, "view")}
                    >
                      {busy === `open-${item.id}` ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Eye size={12} />
                      )}
                      View
                    </AdminButton>
                    <AdminButton
                      size="sm"
                      variant="secondary"
                      disabled={busy === `open-${item.id}`}
                      onClick={() => void openItem(item, "download")}
                    >
                      <Download size={12} /> Download
                    </AdminButton>
                    {item.status === "archived" && (
                      <AdminButton
                        size="sm"
                        variant="secondary"
                        disabled={busy === `restore-${item.id}`}
                        onClick={() => void restore(item)}
                      >
                        {busy === `restore-${item.id}` ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <RotateCcw size={12} />
                        )}
                        Restore
                      </AdminButton>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-[11px]">
              <thead className="border-b border-vault-border text-[10px] uppercase tracking-wider text-vault-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 font-medium">Vault</th>
                  <th className="px-3 py-2 font-medium">Size</th>
                  <th className="px-3 py-2 font-medium">Deleted</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Move</th>
                  <th className="px-3 py-2 font-medium">Storage</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-vault-border">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-vault-elevated/40">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-muted">
                          {item.type === "video" ? <FileVideo size={13} /> : <FileImage size={13} />}
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-[240px] truncate font-medium text-vault-text">{item.name}</p>
                          <p className="font-mono text-[10px] text-vault-muted">
                            {shortId(item.id)} · {item.format || item.resourceType}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="text-vault-text">{item.vaultName || "—"}</p>
                      <p className="font-mono text-[10px] text-vault-muted">{item.vaultId}</p>
                    </td>
                    <td className="px-3 py-2.5 text-vault-text">{item.size || formatBytes(item.sizeBytes)}</td>
                    <td className="px-3 py-2.5 text-vault-muted">{formatDate(item.deletedAt)}</td>
                    <td className="px-3 py-2.5">
                      <AdminBadge tone={statusTone(item.status)}>{item.status}</AdminBadge>
                    </td>
                    <td className="px-3 py-2.5">
                      <AdminBadge tone={statusTone(item.moveState)}>{item.moveState}</AdminBadge>
                      {item.moveError && (
                        <p className="mt-1 max-w-[180px] truncate text-[10px] text-vault-danger" title={item.moveError}>
                          {item.moveError}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[10px] text-vault-muted">
                      {item.storageAccountKey}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <AdminButton
                          size="sm"
                          variant="ghost"
                          title="View signed URL"
                          disabled={busy === `open-${item.id}`}
                          onClick={() => void openItem(item, "view")}
                        >
                          {busy === `open-${item.id}` ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Eye size={12} />
                          )}
                        </AdminButton>
                        <AdminButton
                          size="sm"
                          variant="ghost"
                          title="Download"
                          disabled={busy === `open-${item.id}`}
                          onClick={() => void openItem(item, "download")}
                        >
                          <Download size={12} />
                        </AdminButton>
                        {item.status === "archived" && (
                          <AdminButton
                            size="sm"
                            variant="ghost"
                            title="Restore into vault"
                            disabled={busy === `restore-${item.id}`}
                            onClick={() => void restore(item)}
                          >
                            {busy === `restore-${item.id}` ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <RotateCcw size={12} />
                            )}
                          </AdminButton>
                        )}
                      </div>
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
