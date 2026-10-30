import { BottomSheet } from '@/components/ui/bottom-sheet';

/* ============ Smooth Confirm Dialog (mobile bottom sheet) ============ */
export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel = 'Confirm', destructive = true, onConfirm,
}: {
  open: boolean; onOpenChange: (v: boolean) => void;
  title: string; description: string;
  confirmLabel?: string; destructive?: boolean;
  onConfirm: () => void;
}) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      bodyClassName="hidden sm:block"
      footer={
        <div className="flex gap-2">
          <button
            onClick={() => onOpenChange(false)}
            className="min-h-11 flex-1 border border-vault-border text-xs text-vault-text transition-colors hover:bg-vault-elevated"
          >
            Cancel
          </button>
          <button
            onClick={() => { onConfirm(); onOpenChange(false); }}
            className={`min-h-11 flex-1 text-xs font-medium transition-opacity hover:opacity-90 ${
              destructive ? 'bg-vault-danger text-white' : 'bg-vault-accent text-vault-bg'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      }
    >
      {null}
    </BottomSheet>
  );
}
