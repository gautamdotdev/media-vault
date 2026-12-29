import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  hideClose?: boolean;
  /** Optional element that receives focus when the sheet opens. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /** Prevent the dialog from moving focus when it opens. */
  preventAutoFocus?: boolean;
  /**
   * Push a history entry so browser/hardware back dismisses the sheet. Disable
   * for route-driven sheets: their own route already provides back behaviour,
   * and a second entry would leave a duplicate page behind.
   */
  useHistory?: boolean;
}

const sheetCounter = { value: 0 };

/**
 * Mobile-first sheet: slides up from the bottom on phones, becomes a centered
 * dialog from `sm` upwards. Radix provides the focus trap, Escape handling,
 * aria wiring and scroll lock; this component adds history integration and
 * swipe-down dismissal.
 *
 * Visual language is intentionally inherited: the same surface, border,
 * radius and elevation tokens as the rest of the app.
 */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  bodyClassName,
  hideClose,
  initialFocusRef,
  preventAutoFocus = false,
  useHistory = true,
}: BottomSheetProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const dragRef = React.useRef<{ startY: number; delta: number; id: number } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const onOpenChangeRef = React.useRef(onOpenChange);
  React.useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  // Hardware/browser back closes the sheet, and closing it manually removes the
  // history entry it pushed. Escape is handled by Radix.
  React.useEffect(() => {
    if (!open || !useHistory) return;
    const id = `mv-sheet-${++sheetCounter.value}`;
    let closedByPop = false;

    try {
      window.history.pushState({ ...window.history.state, __mvSheet: id }, '');
    } catch {
      /* History is unavailable (e.g. sandboxed webview) — dismiss still works. */
    }

    const onPop = () => {
      closedByPop = true;
      onOpenChangeRef.current(false);
    };
    window.addEventListener('popstate', onPop);

    return () => {
      window.removeEventListener('popstate', onPop);
      if (!closedByPop && window.history.state?.__mvSheet === id) {
        window.history.back();
      }
    };
  }, [open, useHistory]);

  React.useEffect(() => {
    if (open && initialFocusRef?.current) {
      const timer = window.setTimeout(() => initialFocusRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, initialFocusRef]);

  const resetDrag = React.useCallback(() => {
    dragRef.current = null;
    setDragging(false);
    if (panelRef.current) panelRef.current.style.transform = '';
  }, []);

  const onDragStart = (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse') return;
    if (scrollRef.current && scrollRef.current.scrollTop > 0) return;
    dragRef.current = { startY: event.clientY, delta: 0, id: event.pointerId };
    setDragging(true);
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  };

  const onDragMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    drag.delta = Math.max(0, event.clientY - drag.startY);
    if (panelRef.current) {
      panelRef.current.style.transform = `translate3d(0, ${drag.delta}px, 0)`;
    }
  };

  const onDragEnd = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const shouldClose = drag.delta > 96;
    resetDrag();
    if (shouldClose) onOpenChange(false);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="sheet-overlay fixed inset-0 bg-black/60 backdrop-blur-sm"
          style={{ zIndex: 'var(--z-overlay)' }}
        />
        <DialogPrimitive.Content
          ref={panelRef}
          onOpenAutoFocus={preventAutoFocus ? (event) => event.preventDefault() : undefined}
          className={cn(
            'sheet-panel fixed inset-x-0 bottom-0 flex max-h-[90dvh] flex-col overflow-hidden',
            'rounded-t-2xl border border-b-0 border-vault-border bg-vault-surface text-vault-text shadow-2xl',
            'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[85dvh] sm:w-full sm:max-w-md',
            'sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg sm:border',
            dragging ? 'transition-none' : '',
            className,
          )}
          style={{
            zIndex: 'var(--z-sheet)',
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          }}
        >
          <div
            className="flex flex-col"
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={resetDrag}
            style={{ touchAction: 'none' }}
          >
            <div className="flex justify-center pt-3 pb-1 sm:hidden" aria-hidden>
              <span className="h-1 w-10 rounded-full bg-vault-border" />
            </div>
            <div className="flex min-h-11 items-start gap-3 px-4 pb-3 pt-2 sm:pt-4">
              <div className="min-w-0 flex-1">
                <DialogPrimitive.Title className="text-sm font-semibold leading-5 text-vault-text">
                  {title}
                </DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description className="mt-1 text-xs leading-relaxed text-vault-muted">
                    {description}
                  </DialogPrimitive.Description>
                ) : (
                  <DialogPrimitive.Description className="sr-only">
                    {title}
                  </DialogPrimitive.Description>
                )}
              </div>
              {!hideClose && (
                <DialogPrimitive.Close
                  aria-label="Close"
                  className="-mr-2 flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                >
                  <X size={18} />
                </DialogPrimitive.Close>
              )}
            </div>
          </div>

          <div
            ref={scrollRef}
            className={cn(
              'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4',
              bodyClassName,
            )}
          >
            {children}
          </div>

          {footer && (
            <div className="border-t border-vault-border px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
