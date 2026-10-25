const DEVICE_ID_KEY = "media-vault-device-id";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage can be unavailable in private mode */
  }
}

function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getDeviceId(): string {
  const existing = readStorage(DEVICE_ID_KEY);
  if (existing) return existing;
  const id = createId();
  writeStorage(DEVICE_ID_KEY, id);
  return id;
}

function describeBrowser(ua: string): string {
  if (/Edg\//i.test(ua)) return "Edge";
  if (/OPR\//i.test(ua)) return "Opera";
  if (/SamsungBrowser/i.test(ua)) return "Samsung Internet";
  if (/Firefox\//i.test(ua) || /FxiOS/i.test(ua)) return "Firefox";
  if (/Chrome\//i.test(ua) || /CriOS/i.test(ua)) return "Chrome";
  if (/Safari\//i.test(ua)) return "Safari";
  return "Browser";
}

function describeOs(ua: string): string {
  if (/Windows NT 10/i.test(ua)) return "Windows";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
  if (/Android/i.test(ua)) return "Android";
  if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
  if (/CrOS/i.test(ua)) return "ChromeOS";
  if (/Linux/i.test(ua)) return "Linux";
  return "Device";
}

function deviceType(ua: string): "mobile" | "tablet" | "desktop" {
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod/i.test(ua)) return "mobile";
  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return "tablet";
  return "desktop";
}

/**
 * Headers that add human-readable context to server-side audit logs. They are
 * intentionally non-identifying beyond what the browser already sends.
 */
export function getDeviceHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};

  const ua = navigator.userAgent || "";
  const screenSize = window.screen
    ? `${window.screen.width}x${window.screen.height}`
    : "";
  const timezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  })();

  return {
    "X-Client-Device-Id": getDeviceId(),
    "X-Client-Device-Name": `${describeBrowser(ua)} on ${describeOs(ua)}`,
    "X-Client-Device-Type": deviceType(ua),
    "X-Client-Platform": navigator.platform || "",
    "X-Client-Language": navigator.language || "",
    "X-Client-Timezone": timezone,
    "X-Client-Screen": screenSize,
  };
}

export function deviceSummary(): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return `${describeBrowser(ua)} on ${describeOs(ua)}`;
}
