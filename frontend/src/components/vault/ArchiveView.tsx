import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FileVideo,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  api,
  type ArchiveGrant,
  type ArchiveSummary,
  type ArchivedMediaItem,
} from "@/lib/api";
import { formatBytes } from "@/lib/upload/uploadEngine";
import { useToast } from "./Toast";

function formatDate(value?: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return "—";
  }
}

export function ArchiveView({
  vaultId,
  vaultName,
  onBack,
}: {
  vaultId: string;
  vaultName: string;
  onBack: () => void;
}) {
  const { showToast } = useToast();
  const [summary, setSummary] = useState<ArchiveSummary | null>(null);
  const [grant, setGrant] = useState<ArchiveGrant | null>(null);
  const [grants, setGrants] = useState<ArchiveGrant[]>([]);
  const [items, setItems] = useState<ArchivedMediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    const [nextSummary, nextGrants] = await Promise.all([
      api.getArchiveSummary(vaultId),
      api.listArchiveGrants(vaultId).catch(() => []),
    ]);
    setSummary(nextSummary);
    setGrant(nextSummary.grant);
    setGrants(nextGrants);
    return nextSummary;
  }, [vaultId]);

  const loadItems = useCallback(
    async (activeGrant: ArchiveGrant | null = grant) => {
      if (!activeGrant) {
        setItems([]);
        setTotalPages(1);
        return;
      }
      const result = await api.getArchiveItems(vaultId, { page, limit: 24, search: query });
      setItems(result.items);
      setTotalPages(result.pagination.totalPages || 1);
      setGrant(result.grant || activeGrant);
    },
    [grant, page, query, vaultId],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextSummary = await loadSummary();
      await loadItems(nextSummary.grant);
    } catch (loadError) {
      const status = (loadError as { status?: number }).status;
      if (status === 403) {
        setGrant(null);
      } else {
        setError(loadError instanceof Error ? loadError.message : "Could not load the archive");
      }
    } finally {
      setLoading(false);
    }
  }, [loadItems, loadSummary]);

  useEffect(() => {
    void refresh();
    // Reload when pagination or the committed search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const requestAccess = async () => {
    setRequesting(true);
    setError(null);
    try {
      const result = await api.createArchiveRequest(vaultId, { scope: { type: "all", archivedIds: [] } });
      setSummary((current) => (current ? { ...current, pendingRequest: result.request } : current));
      showToast("success", result.existing ? "You already have a pending request" : "Backup access requested");
      await loadSummary();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not request access");
    } finally {
      setRequesting(false);
    }
  };

  const cancelRequest = async () => {
    const pending = summary?.pendingRequest;
    if (!pending) return;
    setRequesting(true);
    try {
      await api.cancelArchiveRequest(vaultId, pending.id);
      showToast("success", "Request cancelled");
      await loadSummary();
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : "Could not cancel the request");
    } finally {
      setRequesting(false);
    }
  };

  const openItem = async (item: ArchivedMediaItem, mode: "view" | "download") => {
    setBusyItem(item.id);
    setError(null);
    try {
      const access = await api.getArchiveItemAccess(vaultId, item.id, mode);
      if (mode === "download") {
        const anchor = document.createElement("a");
        anchor.href = access.url;
        anchor.download = item.name || "archived-media";
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } else {
        window.open(access.url, "_blank", "noopener,noreferrer");
      }
    } catch (accessError) {
      setError(accessError instanceof Error ? accessError.message : "Could not open the archived item");
    } finally {
      setBusyItem(null);
    }
  };

  const activeGrants = grants.filter(
    (candidate) => !candidate.revokedAt && new Date(candidate.expiresAt).getTime() > Date.now(),
  );

  return (
    <div className="flex h-dvh-app flex-col bg-vault-bg">
      <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
        <button
          onClick={onBack}
          aria-label="Back to vault"
          className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-vault-text">Backup archive</p>
          <p className="truncate text-[10px] text-vault-muted">{vaultName}</p>
        </div>
        <button
          onClick={() => void refresh()}
          disabled={loading}
          className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
          title="Refresh archive"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-page pb-16 pt-5">
        <div className="mx-auto max-w-3xl space-y-5">
          <section className="border border-vault-border bg-vault-surface p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-muted">
                <Archive size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-xs font-semibold text-vault-text">Archived media</h2>
                <p className="mt-1 text-[11px] leading-relaxed text-vault-muted">
                  Deleting media moves it here instead of destroying it. Archived items are only
                  visible after an administrator approves time-limited access.
                </p>
                {summary && (
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] text-vault-muted sm:grid-cols-4">
                    <div>
                      <p className="uppercase tracking-wider">Items</p>
                      <p className="mt-0.5 text-sm font-medium text-vault-text">{summary.count}</p>
                    </div>
                    <div>
                      <p className="uppercase tracking-wider">Size</p>
                      <p className="mt-0.5 text-sm font-medium text-vault-text">
                        {formatBytes(summary.bytes)}
                      </p>
                    </div>
                    <div>
                      <p className="uppercase tracking-wider">Oldest</p>
                      <p className="mt-0.5 text-vault-text">{formatDate(summary.oldest)}</p>
                    </div>
                    <div>
                      <p className="uppercase tracking-wider">Newest</p>
                      <p className="mt-0.5 text-vault-text">{formatDate(summary.newest)}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {!grant && (
            <section className="border border-vault-border bg-vault-surface p-4">
              <div className="flex items-start gap-3">
                <ShieldCheck size={16} className="mt-0.5 flex-shrink-0 text-vault-muted" />
                <div className="min-w-0 flex-1">
                  {summary?.pendingRequest ? (
                    <>
                      <p className="text-xs font-medium text-vault-text">Access request pending</p>
                      <p className="mt-1 text-[10px] leading-relaxed text-vault-muted">
                        An administrator must approve this request before archived items can be
                        viewed or downloaded. Requested {formatDate(summary.pendingRequest.createdAt)}.
                      </p>
                      <button
                        onClick={() => void cancelRequest()}
                        disabled={requesting}
                        className="mt-3 flex min-h-11 items-center gap-2 border border-vault-border px-3 py-2 text-xs text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
                      >
                        {requesting ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                        Cancel request
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-medium text-vault-text">Request backup access</p>
                      <p className="mt-1 text-[10px] leading-relaxed text-vault-muted">
                        Ask the administrator for temporary access to this vault&apos;s archive. You
                        can request all items; the administrator chooses the duration and whether
                        downloads are allowed.
                      </p>
                      <button
                        onClick={() => void requestAccess()}
                        disabled={requesting}
                        className="mt-3 flex min-h-11 items-center gap-2 bg-vault-accent px-3 py-2 text-xs font-semibold text-vault-bg transition-opacity hover:opacity-90 disabled:opacity-40"
                      >
                        {requesting ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                        Request access
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}

          {grant && (
            <section className="border border-vault-border bg-vault-surface">
              <div className="flex flex-wrap items-center gap-2 border-b border-vault-border px-page py-3">
                <ShieldCheck size={14} className="text-vault-success" />
                <p className="text-xs font-medium text-vault-text">
                  Access granted until {formatDate(grant.expiresAt)}
                </p>
                <span className="ml-auto text-[10px] text-vault-muted">
                  {grant.all ? "All archived items" : `${grant.archivedIds.length} selected item(s)`} ·{" "}
                  {grant.allowDownload ? "view + download" : "view only"}
                </span>
              </div>

              <div className="border-b border-vault-border p-3">
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search archived media…"
                  className="min-h-11 w-full border border-vault-border bg-vault-bg px-3 py-2 text-sm text-vault-text outline-none transition-colors placeholder:text-vault-muted/60 focus:border-vault-muted"
                />
              </div>

              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-vault-muted">
                  <Loader2 size={14} className="animate-spin" /> Loading archive…
                </div>
              ) : items.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs text-vault-muted">
                  No archived items are available for this grant.
                </p>
              ) : (
                <div className="divide-y divide-vault-border">
                  {items.map((item) => (
                    <div key={item.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-muted">
                        {item.type === "video" ? <FileVideo size={14} /> : <FileImage size={14} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs text-vault-text">{item.name}</p>
                        <p className="mt-0.5 text-[10px] text-vault-muted">
                          {item.size} · deleted {formatDate(item.deletedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => void openItem(item, "view")}
                          disabled={busyItem === item.id}
                          className="flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:bg-vault-elevated hover:text-vault-text disabled:opacity-40"
                          title="View"
                          aria-label="View archived item"
                        >
                          {busyItem === item.id ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                        </button>
                        {grant.allowDownload && (
                          <button
                            onClick={() => void openItem(item, "download")}
                            disabled={busyItem === item.id}
                            className="flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:bg-vault-elevated hover:text-vault-text disabled:opacity-40"
                            title="Download"
                            aria-label="Download archived item"
                          >
                            <Download size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-vault-border px-4 py-3">
                  <button
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    disabled={page <= 1}
                    className="flex items-center gap-1 text-[10px] text-vault-muted transition-colors hover:text-vault-text disabled:opacity-30"
                  >
                    <ChevronLeft size={13} /> Previous
                  </button>
                  <span className="text-[10px] text-vault-muted">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                    disabled={page >= totalPages}
                    className="flex items-center gap-1 text-[10px] text-vault-muted transition-colors hover:text-vault-text disabled:opacity-30"
                  >
                    Next <ChevronRight size={13} />
                  </button>
                </div>
              )}
            </section>
          )}

          {activeGrants.length > 0 && (
            <section className="border border-vault-border bg-vault-surface p-4">
              <h2 className="text-xs font-semibold text-vault-text">Access history</h2>
              <div className="mt-2 space-y-2">
                {activeGrants.slice(0, 5).map((candidate) => (
                  <div key={candidate.id} className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-vault-muted">
                      {candidate.all ? "All items" : `${candidate.archivedIds.length} item(s)`} ·{" "}
                      {candidate.allowDownload ? "download" : "view"}
                    </span>
                    <span className="text-vault-muted">expires {formatDate(candidate.expiresAt)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {error && (
            <p className="border border-vault-danger/25 bg-vault-danger/5 px-3 py-2 text-xs text-vault-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
