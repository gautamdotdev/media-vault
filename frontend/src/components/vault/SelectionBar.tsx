import { AnimatePresence, motion } from 'framer-motion';
import { Save, Loader2 } from 'lucide-react';

interface SelectionBarProps {
  shareMode: 'full' | 'selected';
  shareSelectionCount: number;
  shareSaving: boolean;
  /** Any share mutation in flight (toggle or save) — disables the save button. */
  shareBusy?: boolean;
  onCancelShareSelection: () => void;
  onSaveShareSelection: () => void;
}

/**
 * Bottom action bar for the share picker. The media selection actions live in
 * the morphing top app bar; this bar only appears for the share-specific flow.
 */
export function SelectionBar({
  shareMode,
  shareSelectionCount,
  shareSaving,
  shareBusy = shareSaving,
  onCancelShareSelection,
  onSaveShareSelection,
}: SelectionBarProps) {
  return (
    <AnimatePresence>
      {shareMode === 'selected' && (
        <motion.div
          initial={{ y: 80 }}
          animate={{ y: 0 }}
          exit={{ y: 80 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="safe-bottom fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-vault-border bg-vault-surface px-page py-3"
        >
          <span className="min-w-0 flex-1 truncate text-xs text-vault-muted" aria-live="polite">
            {shareSelectionCount} selected for sharing
          </span>
          <div className="flex flex-shrink-0 gap-2">
            <button
              onClick={onCancelShareSelection}
              className="min-h-11 border border-vault-border px-3 text-xs text-vault-text transition-colors hover:bg-vault-elevated"
            >
              Cancel
            </button>
            <button
              onClick={onSaveShareSelection}
              disabled={shareBusy || shareSelectionCount === 0}
              className="flex min-h-11 items-center gap-2 bg-vault-accent px-3 text-xs font-medium text-vault-bg transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {shareSaving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
              Save Selection
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
