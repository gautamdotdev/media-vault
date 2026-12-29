import { useCallback, useEffect, useState } from 'react';
import {
  ChevronRight,
  Clock,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useVaultActions } from '@/hooks/useVaultActions';
import { useToast } from './Toast';
import { VaultImage, VaultVideoThumb } from './mediaThumbs';
import { DangerConfirmDialog } from './DangerConfirmDialog';
import { isImageMedia, isVideoMedia } from './mediaType';
import type { MediaItem } from './types';

type PendingDelete =
  | { type: 'item'; item: MediaItem }
  | { type: 'all' };

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function daysLeft(expiresAt: string | null | undefined): string {
  if (!expiresAt) return '30-day retention';
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(ms)) return '30-day retention';
  if (ms <= 0) return 'Deleting soon';
  const days = Math.ceil(ms / (24 * 60 * 60 * 1000));
  if (days <= 1) return 'Expires within a day';
  return `Expires in ${days} days`;
}

export function TrashView({
  vaultId,
  vaultName,
  onBack,
}: {
  vaultId: string;
  vaultName: string;
  onBack: () => void;
}) {
  const { restoreTrash, deleteTrashNow, clearTrash } = useVaultActions(vaultId);
  const { showToast } = useToast();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [retentionDays, setRetentionDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const load = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const result = await api.getTrash(vaultId);
      setItems(result.items);
      setRetentionDays(result.retentionDays || 30);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load Trash');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [vaultId]);

  useEffect(() => {
    void load();
  }, [load]);

  const restore = async (item: MediaItem) => {
    setBusyId(item.id);
    try {
      await restoreTrash([item.id]);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      showToast('success', 'Item restored to your vault');
    } catch (restoreError) {
      showToast('error', restoreError instanceof Error ? restoreError.message : 'Could not restore item');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      if (pendingDelete.type === 'all') {
        await clearTrash();
        setItems([]);
        showToast('success', 'Trash emptied');
      } else {
        const { item } = pendingDelete;
        await deleteTrashNow([item.id]);
        setItems((current) => current.filter((entry) => entry.id !== item.id));
        showToast('success', 'Item permanently deleted');
      }
      setPendingDelete(null);
    } catch (deleteError) {
      showToast('error', deleteError instanceof Error ? deleteError.message : 'Could not delete item');
      throw deleteError;
    }
  };

  return (
    <div className="flex h-dvh-app flex-col bg-vault-bg">
      <header className="safe-top sticky top-0 z-30 flex-shrink-0 border-b border-vault-border bg-vault-bg/95 backdrop-blur">
        <div className="flex min-h-14 items-center gap-2 px-page">
          <button
            onClick={onBack}
            aria-label="Back to vault"
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
          >
            <ChevronRight size={20} className="rotate-180" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold text-vault-text">Trash</h1>
            <p className="mt-0.5 truncate text-[10px] text-vault-muted">{vaultName}</p>
          </div>
          <button
            onClick={() => void load(true)}
            disabled={refreshing}
            aria-label="Refresh Trash"
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
          >
            <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-4xl px-page pb-16 pt-5">
          <div className="flex items-start gap-3 border border-vault-border bg-vault-surface p-4">
            <Clock size={18} className="mt-0.5 flex-shrink-0 text-vault-muted" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-vault-text">
                Items stay in Trash for {retentionDays} days
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-vault-muted">
                Deleted media can be restored before it expires. After {retentionDays} days, or
                when you choose Delete now, it is permanently removed from your vault.
              </p>
            </div>
            {items.length > 0 && (
              <button
                onClick={() => setPendingDelete({ type: 'all' })}
                className="min-h-11 flex-shrink-0 border border-vault-danger/30 px-3 text-[10px] font-medium text-vault-danger transition-colors hover:bg-vault-danger/10"
              >
                Empty Trash
              </button>
            )}
          </div>

          {error && (
            <div className="mt-4 border border-vault-danger/30 bg-vault-danger/5 p-3 text-xs text-vault-danger">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-vault-muted">
              <Loader2 size={22} className="animate-spin" />
              <p className="text-xs">Loading Trash…</p>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-20 text-center">
              <Trash2 size={28} className="text-vault-muted/60" />
              <p className="text-sm font-medium text-vault-text">Trash is empty</p>
              <p className="max-w-xs text-[11px] leading-relaxed text-vault-muted">
                Media you delete from this vault will appear here for {retentionDays} days.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {items.map((item) => {
                const busy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 border border-vault-border bg-vault-surface p-2.5"
                  >
                    <div className="h-14 w-14 flex-shrink-0 overflow-hidden bg-vault-elevated">
                      {isImageMedia(item) && item.url ? (
                        <VaultImage media={item} className="h-full w-full object-cover" width={160} sizes="56px" />
                      ) : isVideoMedia(item) && item.url ? (
                        <VaultVideoThumb media={item} className="h-full w-full object-cover" width={160} />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] text-vault-muted">
                          {item.type}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-vault-text">{item.name}</p>
                      <p className="mt-1 truncate text-[10px] text-vault-muted">
                        {item.size} · Deleted {formatDate(item.trashedAt)} · {daysLeft(item.trashExpiresAt)}
                      </p>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => void restore(item)}
                        disabled={busy || Boolean(busyId)}
                        className="flex min-h-11 items-center gap-1.5 border border-vault-border px-2.5 text-[10px] font-medium text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40 sm:px-3"
                      >
                        {busy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                        <span className="hidden min-[380px]:inline">Restore</span>
                      </button>
                      <button
                        onClick={() => setPendingDelete({ type: 'item', item })}
                        disabled={busy || Boolean(busyId)}
                        className="flex min-h-11 items-center gap-1.5 border border-vault-danger/30 px-2.5 text-[10px] font-medium text-vault-danger transition-colors hover:bg-vault-danger/10 disabled:opacity-40 sm:px-3"
                      >
                        <Trash2 size={13} />
                        <span className="hidden min-[380px]:inline">Delete now</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <DangerConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        title={
          pendingDelete?.type === 'all'
            ? 'Empty Trash permanently?'
            : pendingDelete
              ? `Delete “${pendingDelete.item.name}” now?`
              : 'Delete permanently?'
        }
        description={
          pendingDelete?.type === 'all'
            ? 'Every item in Trash will be permanently removed from your vault.'
            : 'This item will be permanently removed from your vault without waiting for the retention period.'
        }
        consequences={
          pendingDelete?.type === 'all'
            ? [
                `${items.length} item(s) will be permanently removed from your vault`,
                'This cannot be undone',
              ]
            : [
                'The item will be permanently removed from your vault',
                'This cannot be undone',
              ]
        }
        phrase={pendingDelete?.type === 'all' ? 'EMPTY TRASH' : 'DELETE NOW'}
        confirmLabel={pendingDelete?.type === 'all' ? 'Empty Trash' : 'Delete now'}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
