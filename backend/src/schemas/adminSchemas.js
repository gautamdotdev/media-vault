import { z } from "zod";

const vaultIdPattern = /^[A-Za-z0-9_-]{4,64}$/;
const accountKeyPattern = /^[A-Za-z0-9_-]{1,64}$/;

export const adminLoginSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
  password: z.string().min(1).max(200),
});

export const adminReauthSchema = z.object({
  password: z.string().min(1).max(200),
});

export const adminAccountCreateSchema = z
  .object({
    provider: z.enum(["cloudinary", "r2"]).default("cloudinary"),
    label: z.string().trim().min(1).max(120),
    // Cloudinary fields
    cloudName: z.string().trim().min(1).max(200).optional(),
    apiKey: z.string().trim().min(1).max(300).optional(),
    apiSecret: z.string().trim().min(1).max(300).optional(),
    // R2 / S3-compatible fields
    bucket: z.string().trim().min(1).max(200).optional(),
    region: z.string().trim().min(1).max(80).optional(),
    endpoint: z.string().trim().url().max(500).optional(),
    publicBaseUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
    accessKeyId: z.string().trim().min(1).max(300).optional(),
    secretAccessKey: z.string().trim().min(1).max(300).optional(),
    priority: z.coerce.number().int().min(0).max(10000).optional(),
    weight: z.coerce.number().min(0).max(1000).optional(),
    capacityBytes: z.coerce.number().min(0).nullable().optional(),
    maxFileBytes: z.coerce.number().min(0).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.provider === "cloudinary") {
      for (const field of ["cloudName", "apiKey", "apiSecret"]) {
        if (!value[field]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} is required for Cloudinary accounts`,
          });
        }
      }
    } else {
      for (const field of ["bucket", "endpoint", "accessKeyId", "secretAccessKey"]) {
        if (!value[field]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} is required for Cloudflare R2 accounts`,
          });
        }
      }
    }
  });

export const adminAccountUpdateSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["active", "readonly", "draining", "disabled"]).optional(),
  priority: z.coerce.number().int().min(0).max(10000).optional(),
  weight: z.coerce.number().min(0).max(1000).optional(),
  capacityBytes: z.coerce.number().min(0).nullable().optional(),
  maxFileBytes: z.coerce.number().min(0).nullable().optional(),
  bucket: z.string().trim().min(1).max(200).optional(),
  region: z.string().trim().min(1).max(80).optional(),
  endpoint: z.string().trim().url().max(500).optional(),
  publicBaseUrl: z.string().trim().url().max(500).nullable().optional().or(z.literal("")),
});

export const adminAccountKeyParams = z.object({
  key: z.string().regex(accountKeyPattern, "Invalid account key"),
});

export const adminRotateSchema = z.object({
  apiKey: z.string().trim().min(1).max(300).optional(),
  apiSecret: z.string().trim().min(1).max(300).optional(),
  accessKeyId: z.string().trim().min(1).max(300).optional(),
  secretAccessKey: z.string().trim().min(1).max(300).optional(),
});

export const adminStorageSettingsSchema = z.object({
  strategy: z.enum(["fill-first", "least-used", "round-robin"]).optional(),
  fillThresholdPct: z.coerce.number().int().min(1).max(100).optional(),
  defaultAcceptingUploads: z.boolean().optional(),
  primaryStorageAccountKey: z.string().regex(accountKeyPattern).nullable().optional(),
  primaryServerUrl: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//i.test(value), "Must be an HTTP(S) URL")
    .max(500)
    .nullable()
    .optional(),
  secondaryServerUrl: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//i.test(value), "Must be an HTTP(S) URL")
    .max(500)
    .nullable()
    .optional(),
  rateLimits: z
    .object({
      general: z.coerce.number().int().min(1).max(100000).optional(),
      access: z.coerce.number().int().min(1).max(100000).optional(),
      sensitive: z.coerce.number().int().min(1).max(100000).optional(),
      vault: z.coerce.number().int().min(1).max(100000).optional(),
      uploadJob: z.coerce.number().int().min(1).max(100000).optional(),
      admin: z.coerce.number().int().min(1).max(100000).optional(),
    })
    .optional(),
  rateLimitExemptVaultIds: z
    .array(z.string().trim().min(4).max(64).regex(/^[A-Za-z0-9_-]+$/))
    .max(1000)
    .optional(),
  uploadMaxFileBytesOverride: z
    .coerce.number()
    .int()
    .min(1)
    .max(5 * 1024 * 1024 * 1024)
    .nullable()
    .optional(),
  replicationEnabled: z.boolean().optional(),
  replicationCopies: z.coerce.number().int().min(1).max(5).optional(),
  replicationTargetKeys: z.array(z.string().regex(accountKeyPattern)).max(50).optional(),
});

export const adminMigrationSchema = z.object({
  sourceKey: z.string().regex(accountKeyPattern, "Invalid account key"),
  targetKey: z.string().regex(accountKeyPattern, "Invalid account key").optional().nullable(),
});

export const adminMigrationParams = z.object({
  migrationId: z.string().min(1).max(100),
});

export const adminVaultQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  status: z.enum(["active", "destroyed", "deleted", "all"]).optional(),
});

export const adminVaultParams = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId"),
});

export const adminVaultPinSchema = z.object({
  storageAccountKey: z.string().regex(accountKeyPattern).nullable(),
});

export const adminArchiveIdParams = z.object({
  archivedId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid archive id"),
});

export const adminArchiveRequestParams = z.object({
  requestId: z.string().min(1).max(100),
});

export const adminGrantParams = z.object({
  grantId: z.string().min(1).max(100),
});

export const adminGrantListQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern).optional(),
  active: z.enum(["true", "false", "all"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const adminJobQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern).optional(),
  status: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const adminJobParams = z.object({
  jobId: z.string().min(1).max(100),
});

export const adminArchiveRequestQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern).optional(),
  status: z.enum(["pending", "approved", "rejected", "cancelled", "expired", "all"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const adminAuditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  action: z.string().max(100).optional(),
  adminVaultId: z.string().max(64).optional(),
});

export const adminBackupCreateSchema = z.object({
  note: z.string().trim().max(300).optional(),
});

export const adminBackupQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const adminBackupParams = z.object({
  backupId: z.string().min(1).max(100),
});

export const adminDeletedMediaQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  status: z.enum(["deleted", "archived", "restored", "all"]).optional(),
  moveState: z.enum(["pending", "moved", "failed", "kept", "all"]).optional(),
  deletedVia: z.string().max(60).optional(),
  sort: z.enum(["newest", "oldest", "largest"]).optional(),
});

// Archive admin schemas live next to the client archive schemas; re-export so
// the admin router has a single import source.
export { adminArchiveQuerySchema, adminArchiveDecisionSchema } from "./archiveSchemas.js";
