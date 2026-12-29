import { z } from "zod";

const vaultIdPattern = /^[A-Za-z0-9_-]{4,64}$/;

export const vaultIdParams = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
});

const mediaItemSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.enum(["image", "video"]),
  name: z.string().min(1).max(500),
  size: z.string().min(1).max(50),
  date: z.string().min(1).max(64).optional(),
  starred: z.boolean().optional(),
  url: z.string().min(1).max(2000).nullable().optional(),
  duration: z.string().max(50).optional(),
  cloudinaryPublicId: z.string().min(1).max(300).nullable().optional(),
  public_id: z.string().min(1).max(300).optional(),
  folderId: z.string().max(100).nullable().optional(),
});

export const createVaultSchema = z.object({
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8).max(200),
  description: z.string().max(500).optional(),
  biometricRequired: z.boolean().optional(),
  recoveryEmail: z.string().email().max(200).nullable().optional(),
});

export const accessVaultSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  password: z.string().min(1).max(200),
});

export const updateVaultSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  password: z.string().min(8).max(200).optional(),
  themeColor: z.string().max(32).optional(),
  recoveryEmail: z.string().email().max(200).nullable().optional(),
  media: z.array(mediaItemSchema).max(10000).optional(),
});

export const folderNameSchema = z.object({
  name: z.string().trim().min(1).max(120),
  parentFolderId: z.string().min(1).max(100).nullable().optional(),
});

export const folderUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    parentFolderId: z.string().min(1).max(100).nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.parentFolderId !== undefined, {
    message: "Folder name or parent folder is required",
  });

export const folderParams = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  folderId: z.string().min(1).max(100),
});

export const moveMediaFolderSchema = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1).max(500),
  folderId: z.string().min(1).max(100).nullable().optional(),
});

export const trashIdsSchema = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1).max(500),
});

export const recoveryEmailSchema = z.object({
  recoveryEmail: z.string().email().max(200).nullable().or(z.literal("")),
});

export const recoveryRequestSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  email: z.string().email().max(200).optional(),
});

export const recoveryVerifySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  code: z.string().min(4).max(20),
  newPassword: z.string().min(8).max(200),
});

export const destructionScheduleSchema = z.object({
  scheduledFor: z.string().max(64).nullable(),
});

export const uploadMediaSchema = z.object({
  media: z.array(mediaItemSchema).min(1).max(100),
});

export const deleteMediaSchema = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1).max(500),
});

export const shareSettingsSchema = z.object({
  shareEnabled: z.boolean(),
  shareConfig: z
    .object({
      type: z.enum(["full", "selected"]),
      sharedIds: z.array(z.string().min(1).max(100)).max(10000),
    })
    .optional(),
});

export const toggleStarParams = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  mediaId: z.string().min(1).max(100),
});

export const getVaultsQuerySchema = z.object({
  ids: z.string().max(2000).optional(),
});

export const getMediaQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  filter: z.enum(["all", "images", "videos", "starred"]).optional(),
  sort: z.enum(["newest", "oldest", "name", "size"]).optional(),
  search: z.string().max(200).optional(),
});

export const activityLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  category: z
    .enum(["all", "security", "share", "media", "vault", "settings"])
    .optional(),
  status: z.enum(["all", "success", "failed", "warning"]).optional(),
  search: z.string().max(200).optional(),
  action: z.string().max(100).optional(),
});

export const clientActivitySchema = z.object({
  action: z.enum(["vault_locked", "vault_exported"]),
  details: z.record(z.string(), z.unknown()).optional(),
});

export const shareCodeParams = z.object({
  shareCode: z.string().min(1).max(64),
});

export const batchSyncSchema = z.object({
  vaultIds: z.array(z.string().regex(vaultIdPattern)).min(1).max(200),
});

export const uploadSignatureSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  fileName: z.string().min(1).max(500),
  fileSize: z.coerce.number().positive().max(5 * 1024 * 1024 * 1024),
  resourceType: z.enum(["image", "video", "auto"]).optional(),
  folderId: z.string().min(1).max(100).nullable().optional(),
});

export const chunkSignatureSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  publicId: z.string().min(1).max(300),
  chunkIndex: z.coerce.number().int().min(0).max(1000),
  totalChunks: z.coerce.number().int().min(1).max(1000),
  fileSize: z.coerce.number().positive().max(5 * 1024 * 1024 * 1024),
  resourceType: z.enum(["image", "video", "auto"]).optional(),
});

export const completeChunkedSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  publicId: z.string().min(1).max(300),
  resourceType: z.enum(["image", "video", "auto"]).optional(),
});

export const deleteUploadParams = z.object({
  publicId: z.string().min(1).max(300),
});

export const deleteUploadQuerySchema = z.object({
  resourceType: z.enum(["image", "video"]).optional(),
});

export const deleteUploadSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  publicId: z.string().min(1).max(300),
  resourceType: z.enum(["image", "video"]).optional(),
});

export const webauthnVerifySchema = z.object({
  response: z.any(),
  deviceName: z.string().max(100).optional(),
});

export const recoveryCodeSchema = z.object({
  recoveryCode: z.string().min(4).max(64),
});

export const credentialParams = z.object({
  credentialId: z.string().min(1).max(300),
});
