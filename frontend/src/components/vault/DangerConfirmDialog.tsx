import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, Loader2 } from 'lucide-react';

interface DangerConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Concrete consequences shown on the review step. */
  consequences?: string[];
  /** Fixed, meaningful phrase the user must type. Never random. */
  phrase: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Two-step confirmation for irreversible operations. The first step explains
 * exactly what will happen; the second requires typing a fixed phrase. This
 * keeps destructive flows deliberate without relying on random codes.
 */
export function DangerConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  consequences = [],
  phrase,
  confirmLabel = 'Delete permanently',
  busy = false,
  onConfirm,
}: DangerConfirmDialogProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && step === 2) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, step]);

  const confirmed = typed.trim() === phrase;
  const working = busy || submitting;

  const reset = () => {
    setStep(1);
    setTyped('');
    setSubmitting(false);
  };

  const requestClose = () => {
    if (working) return;
    reset();
    onOpenChange(false);
  };

  const handleConfirm = async () => {
    if (!confirmed || working) return;
    setSubmitting(true);
    try {
      await onConfirm();
      reset();
      onOpenChange(false);
    } catch {
      // Keep the dialog open so the caller can surface the error and retry.
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="danger-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm"
            onClick={requestClose}
          />
          <motion.div
            key="danger-panel"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="danger-title"
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed left-1/2 top-1/2 z-[70] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 border border-vault-danger/30 bg-vault-surface shadow-2xl"
          >
            <div className="flex items-start gap-3 border-b border-vault-border p-5">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center bg-vault-danger/10 text-vault-danger">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-vault-danger">
                  {step === 1 ? 'Danger zone' : 'Final confirmation'}
                </p>
                <h2 id="danger-title" className="mt-1 text-sm font-semibold text-vault-text">
                  {title}
                </h2>
              </div>
            </div>

            <div className="space-y-4 p-5">
              {step === 1 ? (
                <>
                  <p className="text-xs leading-relaxed text-vault-muted">{description}</p>
                  {consequences.length > 0 && (
                    <ul className="space-y-2 border border-vault-danger/20 bg-vault-danger/5 p-3">
                      {consequences.map((item) => (
                        <li key={item} className="flex gap-2 text-[11px] leading-relaxed text-vault-text">
                          <span className="mt-1.5 h-1 w-1 flex-shrink-0 bg-vault-danger" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[10px] leading-relaxed text-vault-muted">
                    You will be asked to type <span className="font-mono text-vault-text">{phrase}</span> on the
                    next step.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs leading-relaxed text-vault-muted">{description}</p>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
                      Type <span className="font-mono text-vault-danger">{phrase}</span> to confirm
                    </label>
                    <input
                      ref={inputRef}
                      value={typed}
                      onChange={(event) => setTyped(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && confirmed) void handleConfirm();
                      }}
                      placeholder={phrase}
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full border border-vault-border bg-vault-bg px-3 py-2.5 font-mono text-sm text-vault-text outline-none transition-colors placeholder:text-vault-muted/30 focus:border-vault-danger/60"
                    />
                  </div>
                  <p className="text-[10px] leading-relaxed text-vault-muted">
                    This action is permanent and is recorded in the vault activity log.
                  </p>
                </>
              )}
            </div>

            <div className="flex gap-2 border-t border-vault-border p-4">
              {step === 1 ? (
                <>
                  <button
                    onClick={requestClose}
                    className="flex-1 border border-vault-border py-2.5 text-xs text-vault-text transition-colors hover:bg-vault-elevated"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => setStep(2)}
                    className="flex-1 bg-vault-danger py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Continue
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => { setStep(1); setTyped(''); }}
                    disabled={working}
                    className="flex items-center justify-center gap-1.5 border border-vault-border px-3 py-2.5 text-xs text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
                  >
                    <ArrowLeft size={13} />
                    Back
                  </button>
                  <button
                    onClick={() => void handleConfirm()}
                    disabled={!confirmed || working}
                    className="flex flex-1 items-center justify-center gap-2 bg-vault-danger py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {working && <Loader2 size={13} className="animate-spin" />}
                    {confirmLabel}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
