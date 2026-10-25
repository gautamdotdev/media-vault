import { AnimatePresence, motion } from 'framer-motion';
import { Save, Loader2 } from 'lucide-react';

interface SelectionBarProps {
  selectMode: boolean;
  selectedCount: number;
  onStarSelected: () => void;
  onRemoveSelected: () => void;

  shareMode: 'full' | 'selected';
  shareSelectionCount: number;
  shareSaving: boolean;
  /** Any share mutation in flight (toggle or save) — disables the save button. */
  shareBusy?: boolean;
  onCancelShareSelection: () => void;
  onSaveShareSelection: () => void;
}

export function SelectionBar({
  selectMode,
  selectedCount,
  onStarSelected,
  onRemoveSelected,
  shareMode,
  shareSelectionCount,
  shareSaving,
  shareBusy = shareSaving,
  onCancelShareSelection,
  onSaveShareSelection,
}: SelectionBarProps) {
  return (
    <>
      <AnimatePresence>
        {selectMode && selectedCount > 0 && (
          <motion.div
            initial={{ y: 60 }}
            animate={{ y: 0 }}
            exit={{ y: 60 }}
            className="fixed bottom-0 left-0 right-0 z-40 bg-vault-surface border-t border-vault-border px-4 py-3 flex items-center justify-between safe-bottom"
          >
            <span className="text-xs text-vault-muted">{selectedCount} selected</span>
            <div className="flex gap-2">
              <button onClick={onStarSelected} className="px-3 py-1.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors">
                Star
              </button>
              <button onClick={onRemoveSelected} className="px-3 py-1.5 border border-vault-danger/30 text-vault-danger text-xs hover:bg-vault-danger/10 transition-colors">
                Remove
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {shareMode === 'selected' && (
          <motion.div
            initial={{ y: 60 }}
            animate={{ y: 0 }}
            exit={{ y: 60 }}
            className="fixed bottom-0 left-0 right-0 z-40 bg-vault-surface border-t border-vault-border px-4 py-3 flex items-center justify-between safe-bottom"
          >
            <span className="text-xs text-vault-muted">{shareSelectionCount} selected for sharing</span>
            <div className="flex gap-2">
              <button onClick={onCancelShareSelection} className="px-3 py-1.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors">
                Cancel
              </button>
              <button
                onClick={onSaveShareSelection}
                disabled={shareBusy || shareSelectionCount === 0}
                className="px-3 py-1.5 bg-vault-accent text-vault-bg text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center gap-1"
              >
                {shareSaving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                Save Selection
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
