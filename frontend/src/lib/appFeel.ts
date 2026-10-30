/**
 * Native-app polish shared by the vault app and the admin console.
 *
 * Everything here is progressive enhancement: it never changes business
 * logic, content, colors or typography, only how the shell reacts to native
 * gestures (long-press menu, drag, pull-to-refresh, haptics).
 */

/** Fire a short haptic pulse when the platform supports it. Fails silently. */
export function haptic(pattern: number | number[] = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    /* Vibration is unsupported or blocked — ignore. */
  }
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return Boolean(target.closest('[contenteditable="true"], [data-allow-context-menu]'));
}

/**
 * Suppress the browser right-click / long-press menu on app chrome and media
 * while leaving normal text editing and explicitly copyable areas untouched.
 */
function handleContextMenu(event: MouseEvent): void {
  if (isTextEntry(event.target)) return;
  event.preventDefault();
}

/** Images and videos are media, not draggable files, inside the app shell. */
function handleDragStart(event: DragEvent): void {
  const target = event.target;
  if (target instanceof HTMLImageElement || target instanceof HTMLVideoElement) {
    event.preventDefault();
  }
}

let installed = false;

export function installAppFeel(): () => void {
  if (typeof window === 'undefined' || installed) return () => undefined;
  installed = true;

  document.addEventListener('contextmenu', handleContextMenu);
  document.addEventListener('dragstart', handleDragStart);

  // Mark the standalone (installed PWA) mode so CSS can remove browser-only
  // affordances without changing the normal browser experience.
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  if (standalone) document.documentElement.dataset.displayMode = 'standalone';

  return () => {
    document.removeEventListener('contextmenu', handleContextMenu);
    document.removeEventListener('dragstart', handleDragStart);
    installed = false;
  };
}
