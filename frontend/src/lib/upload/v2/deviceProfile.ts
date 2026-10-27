/**
 * Lightweight device/network profile used by Upload System v2.
 *
 * The goal is not to benchmark the device but to avoid overwhelming low-end
 * phones: fewer parallel uploads, fewer decoded thumbnails, and a conservative
 * compression policy. Everything here is best-effort and must never throw.
 */

export type DeviceTier = "low" | "medium" | "high";

export interface DeviceProfile {
  tier: DeviceTier;
  imageConcurrency: number;
  videoConcurrency: number;
  maxParallel: number;
  thumbnailConcurrency: number;
  compressImages: boolean;
  saveData: boolean;
  effectiveType: string | null;
  deviceMemory: number | null;
  hardwareConcurrency: number | null;
}

interface NavigatorWithHints extends Navigator {
  deviceMemory?: number;
  connection?: {
    effectiveType?: string;
    saveData?: boolean;
  };
}

function readHints() {
  if (typeof navigator === "undefined") {
    return {
      deviceMemory: null as number | null,
      hardwareConcurrency: null as number | null,
      saveData: false,
      effectiveType: null as string | null,
    };
  }

  const nav = navigator as NavigatorWithHints;
  const connection = nav.connection;
  return {
    deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : null,
    saveData: Boolean(connection?.saveData),
    effectiveType: connection?.effectiveType ? String(connection.effectiveType) : null,
  };
}

export function getDeviceProfile(): DeviceProfile {
  const { deviceMemory, hardwareConcurrency, saveData, effectiveType } = readHints();
  const slowNetwork = Boolean(effectiveType && /(^|-)2g$/i.test(effectiveType));

  let tier: DeviceTier = "medium";
  if (saveData || slowNetwork || (deviceMemory !== null && deviceMemory <= 2) || (hardwareConcurrency !== null && hardwareConcurrency <= 2)) {
    tier = "low";
  } else if (
    (deviceMemory === null || deviceMemory >= 8) &&
    (hardwareConcurrency === null || hardwareConcurrency >= 8) &&
    !slowNetwork
  ) {
    tier = "high";
  }

  const limits =
    tier === "low"
      ? { imageConcurrency: 2, videoConcurrency: 1, thumbnailConcurrency: 1 }
      : tier === "high"
        ? { imageConcurrency: 4, videoConcurrency: 2, thumbnailConcurrency: 3 }
        : { imageConcurrency: 3, videoConcurrency: 1, thumbnailConcurrency: 2 };

  return {
    tier,
    ...limits,
    maxParallel: limits.imageConcurrency + limits.videoConcurrency,
    compressImages: tier !== "low" || !saveData,
    saveData,
    effectiveType,
    deviceMemory,
    hardwareConcurrency,
  };
}

export const deviceProfile = getDeviceProfile();
