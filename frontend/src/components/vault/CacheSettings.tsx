import { useCallback, useEffect, useState } from 'react';
import { Database, HardDrive, Loader2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import {
  clearAppCache,
  formatCacheSize,
  getCacheReport,
  hardReload,
  type CacheReport,
} from '@/lib/cacheManager';
import { useUploadV2Store } from '@/lib/upload/v2/uploadV2Store';
import { useToast } from './Toast';

/**
 * Local storage / cache maintenance for the vault app.
 *
 * Clearing keeps sessions, the vault store and pending uploads; a hard reload
 * additionally asks the service worker to fetch a new build first. Both are
 * safe to use when the UI shows a stale bundle or old media thumbnails.
 */
export function CacheSettings() {
  const { showToast } = useToast();
  const [report, setReport] = useState<CacheReport | null>(null);
  const [busy, setBusy] = useState<'clear' | 'reload' | null>(null);

  const refresh = useCallback(async () => {
    setReport(await getCacheReport());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getCacheReport().then((next) => {
      if (!cancelled) setReport(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const clear = async () => {
    setBusy('clear');
    try {
      const result = await clearAppCache();
      await refresh();
      showToast(
        'success',
        result.deletedCaches.length > 0
          ? `Cleared ${result.deletedCaches.length} cache bucket(s)`
          : 'Cache was already empty',
      );
    } catch {
      showToast('error', 'Could not clear cached data');
    } finally {
      setBusy(null);
    }
  };

  const reload = async () => {
    const uploading = useUploadV2Store.getState().active;
    if (
      uploading &&
      !window.confirm(
        'An upload is in progress. Reloading will stop it (the server keeps completed chunks). Reload now?',
      )
    ) {
      return;
    }
    setBusy('reload');
    showToast('info', 'Clearing cache and reloading…');
    await hardReload();
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
        <Metric label="Cached files" value={report ? String(report.cacheEntries) : '—'} icon={<HardDrive size={13} />} />
        <Metric label="App storage" value={report ? formatCacheSize(report.usageBytes) : '—'} icon={<Database size={13} />} />
        <Metric label="Quota" value={report ? formatCacheSize(report.quotaBytes) : '—'} icon={<Database size={13} />} />
        <Metric
          label="Offline shell"
          value={report ? (report.serviceWorkerControlled ? 'active' : 'inactive') : '—'}
          icon={<ShieldCheck size={13} />}
        />
      </div>

      {report?.buckets.filter((bucket) => bucket.entries > 0).length ? (
        <div className="border border-vault-border">
          {report.buckets
            .filter((bucket) => bucket.entries > 0)
            .map((bucket) => (
              <div
                key={bucket.name}
                className="flex items-center justify-between gap-3 border-b border-vault-border/60 px-3 py-2 text-[10px] last:border-b-0"
              >
                <span className="truncate font-mono text-vault-muted">{bucket.name}</span>
                <span className="flex-shrink-0 text-vault-text">{bucket.entries}</span>
              </div>
            ))}
        </div>
      ) : (
        <p className="text-[10px] text-vault-muted">No cached media yet. Thumbnails are cached as you browse.</p>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => void clear()}
          disabled={busy !== null}
          className="flex min-h-10 items-center justify-center gap-2 border border-vault-border bg-vault-bg px-3 py-2.5 text-xs font-medium text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
        >
          {busy === 'clear' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
          Clear cached media
        </button>
        <button
          type="button"
          onClick={() => void reload()}
          disabled={busy !== null}
          className="flex min-h-10 items-center justify-center gap-2 border border-vault-border bg-vault-bg px-3 py-2.5 text-xs font-medium text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
        >
          {busy === 'reload' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          Clear cache &amp; reload
        </button>
      </div>

      <p className="text-[10px] leading-relaxed text-vault-muted">
        Clearing removes cached thumbnails and old app files. Vaults, sign-in sessions and pending
        uploads are kept. Use this if media looks out of date or the app still runs an old build.
      </p>
    </div>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="border border-vault-border bg-vault-bg px-2.5 py-2">
      <p className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-vault-muted">
        {icon} {label}
      </p>
      <p className="mt-1 truncate text-xs font-medium text-vault-text">{value}</p>
    </div>
  );
}
