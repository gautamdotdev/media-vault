import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, RefreshCw, Trash2, X, CloudUpload } from 'lucide-react';
import { db } from '@/lib/db';
import type { PendingOperation } from '@/lib/db';
import {
  getQueuedUploads,
  removeQueuedUpload,
  type QueuedUpload,
} from '@/lib/upload/offlineUploadStore';
import { discardOperation, retryOperation, syncPendingOperations } from '@/lib/sync';

/**
 * Small floating badge that surfaces offline work waiting to reach the server:
 * queued uploads (blobs in IndexedDB) and queued vault operations.
 *
 * The component only renders when there is something to show, so the normal
 * online experience is unchanged.
 */
export function PendingOperationsIndicator() {
  const [operations, setOperations] = useState<PendingOperation[]>([]);
  const [uploads, setUploads] = useState<QueuedUpload[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [ops, queued] = await Promise.all([db.getPendingOperations(), getQueuedUploads()]);
      setOperations(ops);
      setUploads(queued);
      if (ops.length === 0 && queued.length === 0) setExpanded(false);
    } catch (error) {
      console.warn('Failed to read pending operations', error);
    }
  }, []);

  useEffect(() => {
    void refresh();

    const interval = window.setInterval(() => {
      void refresh();
    }, 5000);

    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const total = operations.length + uploads.length;

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncPendingOperations();
    } finally {
      await refresh();
      setSyncing(false);
    }
  };

  const handleRetry = async (id: string) => {
    setSyncing(true);
    try {
      await retryOperation(id);
    } finally {
      await refresh();
      setSyncing(false);
    }
  };

  const handleDiscard = async (id: string) => {
    await discardOperation(id);
    await refresh();
  };

  const handleDiscardUpload = async (id: string) => {
    await removeQueuedUpload(id);
    await refresh();
  };

  if (total === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[70] w-[calc(100%-2rem)] max-w-xs">
      <AnimatePresence mode="wait">
        {expanded ? (
          <motion.div
            key="panel"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="bg-vault-surface border border-vault-border shadow-xl"
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-vault-border">
              <span className="text-xs font-medium text-vault-text">
                Pending ({total})
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={handleSync}
                  disabled={syncing}
                  title="Sync now"
                  className="w-7 h-7 flex items-center justify-center text-vault-muted hover:text-vault-text transition-colors disabled:opacity-40"
                >
                  <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
                </button>
                <button
                  onClick={() => setExpanded(false)}
                  className="w-7 h-7 flex items-center justify-center text-vault-muted hover:text-vault-text transition-colors"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-vault-border/50">
              {uploads.map((upload) => (
                <div key={upload.id} className="flex items-center gap-2 px-3 py-2">
                  <CloudUpload size={13} className="text-vault-muted flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] text-vault-text truncate">{upload.name}</p>
                    <p className="text-[10px] text-vault-muted">
                      Upload queued{upload.attempts > 0 ? ` · ${upload.attempts} attempt(s)` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => void handleDiscardUpload(upload.id)}
                    title="Discard upload"
                    className="text-vault-muted hover:text-vault-danger transition-colors"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}

              {operations.map((op) => (
                <div key={op.id} className="flex items-center gap-2 px-3 py-2">
                  <AlertCircle
                    size={13}
                    className={op.retryCount > 0 ? 'text-vault-warning flex-shrink-0' : 'text-vault-muted flex-shrink-0'}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] text-vault-text capitalize">{op.type.replace('-', ' ')}</p>
                    <p className="text-[10px] text-vault-muted truncate">
                      {op.retryCount > 0 ? `${op.retryCount} failed attempt(s)` : 'Waiting to sync'}
                    </p>
                  </div>
                  <button
                    onClick={() => void handleRetry(op.id)}
                    title="Retry"
                    className="text-vault-muted hover:text-vault-text transition-colors"
                  >
                    <RefreshCw size={12} />
                  </button>
                  <button
                    onClick={() => void handleDiscard(op.id)}
                    title="Discard"
                    className="text-vault-muted hover:text-vault-danger transition-colors"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="badge"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            onClick={() => setExpanded(true)}
            className="ml-auto flex items-center gap-2 px-3 py-2 bg-vault-surface border border-vault-border text-vault-text text-xs shadow-lg hover:bg-vault-elevated transition-colors"
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-vault-accent opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-vault-accent" />
            </span>
            {total} pending
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
