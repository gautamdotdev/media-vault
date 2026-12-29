import { z } from "zod";

const vaultIdPattern = /^[A-Za-z0-9_-]{4,64}$/;

export const createJobsSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  batchId: z.string().max(100).optional().nullable(),
  deviceId: z.string().max(100).optional().nullable(),
  deviceName: z.string().max(120).optional().nullable(),
  folderId: z.string().max(100).optional().nullable(),
  files: z
    .array(
      z.object({
        clientId: z.string().min(1).max(100),
        fileName: z.string().min(1).max(500),
        fileSize: z.coerce.number().positive().max(5 * 1024 * 1024 * 1024),
        mimeType: z.string().max(200).optional().nullable(),
        resourceType: z.enum(["image", "video", "auto"]).optional(),
        lastModified: z.coerce.number().optional(),
        fingerprint: z.string().max(300).optional(),
        folderId: z.string().max(100).nullable().optional(),
      }),
    )
    .min(1)
    .max(50),
});

export const jobIdParams = z.object({
  jobId: z.string().min(8).max(100),
});

export const progressSchema = z.object({
  uploadedChunks: z.array(z.coerce.number().int().min(0).max(100000)).max(1000).optional(),
  bytesUploaded: z.coerce.number().min(0).max(5 * 1024 * 1024 * 1024).optional(),
});

export const failJobSchema = z.object({
  code: z.string().max(80).optional(),
  message: z.string().max(500).optional(),
  retryable: z.boolean().optional(),
});

export const listJobsQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId").optional(),
  status: z.string().max(200).optional(),
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const reconcileSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId").optional(),
});
