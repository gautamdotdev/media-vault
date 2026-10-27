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

export const adminAccountCreateSchema = z.object({
  label: z.string().trim().min(1).max(120),
  cloudName: z.string().trim().min(1).max(200),
  apiKey: z.string().trim().min(1).max(300),
  apiSecret: z.string().trim().min(1).max(300),
  priority: z.coerce.number().int().min(0).max(10000).optional(),
  weight: z.coerce.number().min(0).max(1000).optional(),
  capacityBytes: z.coerce.number().min(0).nullable().optional(),
  maxFileBytes: z.coerce.number().min(0).nullable().optional(),
});

export const adminAccountUpdateSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["active", "readonly", "draining", "disabled"]).optional(),
  priority: z.coerce.number().int().min(0).max(10000).optional(),
  weight: z.coerce.number().min(0).max(1000).optional(),
  capacityBytes: z.coerce.number().min(0).nullable().optional(),
  maxFileBytes: z.coerce.number().min(0).nullable().optional(),
});

export const adminAccountKeyParams = z.object({
  key: z.string().regex(accountKeyPattern, "Invalid account key"),
});

export const adminRotateSchema = z.object({
  apiKey: z.string().trim().min(1).max(300),
  apiSecret: z.string().trim().min(1).max(300),
});

export const adminStorageSettingsSchema = z.object({
  strategy: z.enum(["fill-first", "least-used", "round-robin"]).optional(),
  fillThresholdPct: z.coerce.number().int().min(1).max(100).optional(),
  defaultAcceptingUploads: z.boolean().optional(),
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
  status: z.enum(["active", "destroyed", "all"]).optional(),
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

// Archive admin schemas live next to the client archive schemas; re-export so
// the admin router has a single import source.
export { adminArchiveQuerySchema, adminArchiveDecisionSchema } from "./archiveSchemas.js";
