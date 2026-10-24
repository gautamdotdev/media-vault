import { motion, AnimatePresence } from 'framer-motion';

/* ============ Smooth Confirm Dialog (framer-motion) ============ */
export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel = 'Confirm', destructive = true, onConfirm,
}: {
  open: boolean; onOpenChange: (v: boolean) => void;
  title: string; description: string;
  confirmLabel?: string; destructive?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            onClick={() => onOpenChange(false)}
          />
          {/* Panel */}
          <motion.div
            key="panel"
            initial={{ opacity: 0, scale: 0.92, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 bg-vault-surface border border-vault-border shadow-2xl p-5"
          >
            <p className="text-sm font-medium text-vault-text mb-1">{title}</p>
            <p className="text-xs text-vault-muted mb-5">{description}</p>
            <div className="flex gap-2">
              <button
                onClick={() => onOpenChange(false)}
                className="flex-1 py-2.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => { onConfirm(); onOpenChange(false); }}
                className={`flex-1 py-2.5 text-xs font-medium transition-opacity hover:opacity-90 ${destructive ? 'bg-vault-danger text-white' : 'bg-vault-accent text-vault-bg'
                  }`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
