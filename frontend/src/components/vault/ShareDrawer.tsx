import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Share2, Save, Loader2, X, ImagePlus } from 'lucide-react';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import type { Vault, ShareAction } from './types';

export function ShareDrawerContent({
  vault,
  shareEnabled,
  shareMode,
  setShareMode,
  shareSelection,
  shareSaving,
  shareAction,
  onToggleShare,
  onSaveSelection,
  onSelectMedia,
  publicLink,
}: {
  vault: Vault;
  shareEnabled: boolean;
  shareMode: 'full' | 'selected';
  setShareMode: (mode: 'full' | 'selected') => void;
  shareSelection: Set<string>;
  shareSaving: boolean;
  shareAction: ShareAction;
  onToggleShare: (enabled: boolean) => Promise<void>;
  onSaveSelection: () => Promise<void>;
  onSelectMedia: () => void;
  publicLink: string;
}) {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const toggling = shareAction === 'enable' || shareAction === 'disable';
  const savingSelection = shareAction === 'save';

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-page pt-6 pb-8">
      <div className="space-y-8">

        {/* Section 1: Full Access (ID + PW) */}
        <section className="space-y-4">
          <h3 className="text-[10px] font-bold text-vault-muted uppercase tracking-[0.2em]">Full Access Credentials</h3>
          <div className="space-y-4 p-4 bg-vault-elevated/50 border border-vault-border">
            <div>
              <label className="text-[10px] text-vault-muted mb-1 block uppercase">Vault ID</label>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono text-vault-text truncate">{vault.id}</code>
                <button
                  onClick={() => { navigator.clipboard.writeText(vault.id); setCopiedId(true); setTimeout(() => setCopiedId(false), 2000); }}
                  className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                  aria-label="Copy vault ID"
                >
                  {copiedId ? <Check size={14} className="text-vault-success" /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <p className="text-[10px] text-vault-muted leading-relaxed">
              Passwords are never stored in the browser or returned by the server. Share the Vault ID
              with someone you trust, then give them the password through a separate secure channel.
            </p>
            <p className="text-[10px] text-vault-warning/80 leading-relaxed">
              Note: this is not end-to-end encryption. Media URLs are public to anyone who has them.
            </p>
          </div>
        </section>

        {/* Section 2: Public Read-Only Access */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-bold text-vault-muted uppercase tracking-[0.2em]">Public Share Link</h3>
            <button
              type="button"
              disabled={shareSaving}
              aria-busy={toggling}
              aria-live="polite"
              aria-label={toggling ? 'Updating share link' : shareEnabled ? 'Disable share link' : 'Enable share link'}
              onClick={() => onToggleShare(!shareEnabled)}
              className={`inline-flex min-h-11 min-w-20 items-center justify-center px-3 text-[10px] font-bold uppercase transition-colors ${
                toggling ? 'cursor-wait opacity-80' : ''
              } ${shareSaving ? 'disabled:cursor-not-allowed disabled:opacity-60' : ''} ${shareEnabled
                ? 'text-vault-success bg-vault-success/10 border border-vault-success/20'
                : 'text-vault-muted border border-vault-border'
              }`}
            >
              {toggling ? (
                <Loader2 size={13} className="animate-spin" aria-hidden />
              ) : (
                shareEnabled ? 'Enabled' : 'Disabled'
              )}
            </button>
          </div>

          {shareEnabled ? (
            <div
              aria-busy={toggling}
              className={`space-y-6 animate-in fade-in slide-in-from-top-2 duration-300 ${
                toggling ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              <div className="p-4 bg-vault-elevated/50 border border-vault-border space-y-4">
                <div>
                  <label className="text-[10px] text-vault-muted mb-1 block uppercase">Shareable Link (Read-Only)</label>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={publicLink}
                      className="flex-1 bg-transparent border-none text-xs text-vault-text focus:outline-none truncate"
                    />
                    <button
                      onClick={() => { navigator.clipboard.writeText(publicLink); setCopiedLink(true); setTimeout(() => setCopiedLink(false), 2000); }}
                      className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                      aria-label="Copy share link"
                    >
                      {copiedLink ? <Check size={14} className="text-vault-success" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                <div className="pt-4 border-t border-vault-border space-y-4">
                  <div>
                    <label className="text-[10px] text-vault-muted mb-2 block uppercase">What to share?</label>
                    <div className="flex gap-2">
                      <button
                        disabled={shareSaving}
                        onClick={() => setShareMode('full')}
                        className={`min-h-11 flex-1 border px-3 text-[10px] font-bold uppercase transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${shareMode === 'full' ? 'bg-vault-text text-vault-bg border-vault-text' : 'border-vault-border text-vault-muted hover:border-vault-muted'
                          }`}
                      >
                        Full Vault
                      </button>
                      <button
                        disabled={shareSaving}
                        onClick={() => setShareMode('selected')}
                        className={`min-h-11 flex-1 border px-3 text-[10px] font-bold uppercase transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${shareMode === 'selected' ? 'bg-vault-text text-vault-bg border-vault-text' : 'border-vault-border text-vault-muted hover:border-vault-muted'
                          }`}
                      >
                        Selected Only
                      </button>
                    </div>
                  </div>

                  {shareMode === 'selected' && (
                    <div className="space-y-3 animate-in fade-in zoom-in-95 duration-200">
                      <div className="flex items-center justify-between gap-3 border border-vault-border bg-vault-bg/60 px-3 py-2">
                        <div>
                          <p className="text-xs font-medium text-vault-text">
                            {shareSelection.size} item{shareSelection.size === 1 ? '' : 's'} selected
                          </p>
                          <p className="text-[10px] text-vault-muted">
                            Only these items appear on the shared page.
                          </p>
                        </div>
                        <button
                          onClick={onSelectMedia}
                          disabled={shareSaving}
                          className="flex min-h-11 flex-shrink-0 items-center gap-2 border border-vault-border px-3 text-[10px] font-semibold text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
                        >
                          <ImagePlus size={12} />
                          {shareSelection.size > 0 ? 'Change' : 'Select'}
                        </button>
                      </div>

                      <button
                        onClick={onSelectMedia}
                        disabled={shareSaving}
                        className="flex min-h-11 w-full items-center justify-center gap-2 border border-dashed border-vault-border px-3 py-3 text-[10px] font-semibold uppercase tracking-wider text-vault-text transition-colors hover:border-vault-muted hover:bg-vault-elevated/60 disabled:opacity-40"
                      >
                        <ImagePlus size={14} />
                        Select media to share
                      </button>

                      <button
                        onClick={onSaveSelection}
                        disabled={shareSaving || shareSelection.size === 0}
                        aria-busy={savingSelection}
                        className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-3 text-[10px] font-bold uppercase text-vault-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {savingSelection ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Save size={12} />}
                        {savingSelection ? 'Saving…' : `Save Selection (${shareSelection.size})`}
                      </button>
                      <p className="text-[9px] text-vault-muted leading-relaxed">
                        The picker opens the full media grid so nothing is hidden behind this panel.
                        Your current selection is saved as a draft until you confirm.
                      </p>
                    </div>
                  )}
                </div>
              </div>
              <p className="text-[10px] text-vault-muted italic leading-relaxed">
                Anyone with this link can view shared media. They cannot delete, upload, or star items.
              </p>
            </div>
          ) : (
            <div className="p-8 border border-dashed border-vault-border flex flex-col items-center justify-center gap-3 opacity-50">
              {shareAction === 'enable' ? (
                <Loader2 size={24} className="animate-spin text-vault-muted" aria-hidden />
              ) : (
                <>
                  <Share2 size={24} className="text-vault-muted" />
                  <p className="text-[10px] text-vault-muted uppercase tracking-widest text-center">Sharing is currently turned off</p>
                </>
              )}
            </div>
          )}
        </section>

      </div>
    </div>
  );
}


interface ShareDrawerProps {
  open: boolean;
  onClose: () => void;
  vault: Vault;
  shareMode: 'full' | 'selected';
  setShareMode: (mode: 'full' | 'selected') => void;
  shareSelection: Set<string>;
  shareSaving: boolean;
  shareAction: ShareAction;
  onToggleShare: (enabled: boolean) => Promise<void>;
  onSaveSelection: () => Promise<void>;
  onSelectMedia: () => void;
  publicLink: string;
}

/** Right-hand share drawer shell on desktop; bottom sheet on phones. */
export function ShareDrawer({
  open,
  onClose,
  vault,
  shareMode,
  setShareMode,
  shareSelection,
  shareSaving,
  shareAction,
  onToggleShare,
  onSaveSelection,
  onSelectMedia,
  publicLink,
}: ShareDrawerProps) {
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!open || isMobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isMobile, onClose]);

  const content = (
    <ShareDrawerContent
      vault={vault}
      shareEnabled={vault.shareEnabled || false}
      shareMode={shareMode}
      setShareMode={setShareMode}
      shareSelection={shareSelection}
      shareSaving={shareSaving}
      shareAction={shareAction}
      onToggleShare={onToggleShare}
      onSaveSelection={onSaveSelection}
      onSelectMedia={onSelectMedia}
      publicLink={publicLink}
    />
  );

  if (isMobile) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => { if (!next) onClose(); }}
        title="Share Access"
        bodyClassName="p-0"
        useHistory={false}
      >
        {content}
      </BottomSheet>
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/40"
            onClick={onClose}
          />
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="fixed bottom-0 right-0 top-0 z-50 flex w-[26rem] max-w-md flex-col border-l border-vault-border bg-vault-bg shadow-2xl"
          >
            <div className="safe-top flex min-h-14 items-center gap-2 border-b border-vault-border px-page">
              <button
                onClick={onClose}
                aria-label="Close share settings"
                className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
              >
                <X size={20} />
              </button>
              <span className="text-sm font-medium text-vault-text">Share Access</span>
            </div>
            {content}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
