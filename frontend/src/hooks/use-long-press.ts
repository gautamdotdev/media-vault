import { useCallback, useEffect, useRef } from 'react';
import { haptic } from '@/lib/appFeel';

interface LongPressOptions {
  onLongPress: () => void;
  onActivate: (event: React.MouseEvent | React.KeyboardEvent) => void;
  /** Long-press duration. 450–500ms feels native without feeling laggy. */
  delay?: number;
  /** Movement in px that cancels the press (a scroll or a drag). */
  moveTolerance?: number;
  disabled?: boolean;
}

/**
 * Pointer-based long press with scroll/movement cancellation. The synthetic
 * click that follows a long press is swallowed so it cannot open the item.
 */
export function useLongPress({
  onLongPress,
  onActivate,
  delay = 480,
  moveTolerance = 8,
  disabled = false,
}: LongPressOptions) {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const firedAt = useRef(0);

  const clear = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    origin.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (disabled || event.button !== 0) return;
      if (event.pointerType === 'mouse') return;
      clear();
      origin.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        timer.current = null;
        firedAt.current = Date.now();
        haptic(10);
        onLongPress();
      }, delay);
    },
    [clear, delay, disabled, onLongPress],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      if (!origin.current) return;
      const dx = event.clientX - origin.current.x;
      const dy = event.clientY - origin.current.y;
      if (Math.hypot(dx, dy) > moveTolerance) clear();
    },
    [clear, moveTolerance],
  );

  const onClick = useCallback(
    (event: React.MouseEvent) => {
      if (Date.now() - firedAt.current < 600) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      onActivate(event);
    },
    [onActivate],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onActivate(event);
      }
    },
    [onActivate],
  );

  return {
    longPressHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
    },
    onClick,
    onKeyDown,
  };
}
