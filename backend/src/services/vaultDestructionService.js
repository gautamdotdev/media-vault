import { BiometricCredential } from "../models/BiometricCredential.js";
import { UploadJob } from "../models/UploadJob.js";
import { archiveMedia } from "./archiveService.js";
import { recordActivity } from "../utils/activityLog.js";

/**
 * Destroy a vault for its user while retaining every media file for the admin
 * "deleted media" view. Used by immediate destroy, scheduled destruction and
 * admin destroy.
 */
export async function destroyVaultInternal({
  vault,
  via = "vault_destroyed",
  reason = "user_destroyed",
  req = null,
}) {
  if (vault.destroyedAt) return { alreadyDestroyed: true, mediaCount: 0 };
  const mediaItems = [...(vault.media || [])];
  const mediaCount = mediaItems.length;

  if (mediaCount) {
    await archiveMedia({
      vault,
      mediaItems,
      via,
      req,
      keepInPlace: true,
    });
  }

  await UploadJob.updateMany(
    {
      vaultId: vault.vaultId,
      status: { $in: ["created", "uploading", "retrying", "stalled", "uploaded", "finalizing"] },
    },
    {
      $set: {
        status: "cancelled",
        lastError: {
          code: "VAULT_DESTROYED",
          message: reason === "scheduled_destroy" ? "Vault destroyed on schedule" : "Vault destroyed",
          retryable: false,
          at: new Date(),
        },
      },
    },
  );
  await BiometricCredential.updateMany(
    { vaultId: vault.vaultId, disabledAt: null },
    { $set: { disabledAt: new Date() } },
  );

  // Reload media may have been pulled by archiveMedia; just clear it.
  vault.media = [];
  vault.folders = [];
  vault.shareEnabled = false;
  vault.shareCode = undefined;
  vault.shareConfig = { type: "full", sharedIds: [] };
  vault.recoveryEmail = null;
  vault.recoveryTokenHash = null;
  vault.recoveryTokenExpiresAt = null;
  vault.scheduledDestroyAt = null;
  vault.scheduledDestroyRequestedAt = null;
  vault.destroyedAt = new Date();
  vault.destroyedReason = reason;
  vault.security = {
    ...(vault.security || {}),
    biometricRequired: false,
    recoveryCodeHashes: [],
    lockedUntil: null,
    failedAttempts: 0,
  };
  await vault.save();

  if (req) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "vault_destroyed",
      category: "vault",
      severity: "critical",
      status: "success",
      summary: "Vault destroyed — deleted media is retained for administrators",
      details: { mediaCount, name: vault.name, reason },
    });
  }

  return { alreadyDestroyed: false, mediaCount };
}
