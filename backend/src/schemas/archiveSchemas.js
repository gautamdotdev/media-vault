import { z } from "zod";

const vaultIdPattern = /^[A-Za-z0-9_-]{4,64}$/;
const objectIdPattern = /^[a-f0-9]{24}$/i;

export const archiveListQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId").optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  type: z.enum(["all", "image", "video"]).optional(),
});

export const archiveRequestSchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId").optional(),
  scope: z
    .object({
      type: z.enum(["all", "selected"]),
      archivedIds: z.array(z.string().min(1).max(100)).max(1000).optional(),
    })
    .optional(),
  note: z.string().max(500).optional(),
});

export const archiveRequestParams = z.object({
  requestId: z.string().min(1).max(100),
});

export const archivedMediaParams = z.object({
  archivedId: z.string().regex(objectIdPattern, "Invalid archive id"),
});

export const archiveAccessQuerySchema = z.object({
  mode: z.enum(["view", "download"]).optional(),
});

export const adminArchiveQuerySchema = z.object({
  vaultId: z.string().regex(vaultIdPattern, "Invalid vaultId").optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  status: z.enum(["archived", "deleted", "restored", "all"]).optional(),
  moveState: z.enum(["pending", "moved", "failed", "kept", "all"]).optional(),
  deletedVia: z.string().max(60).optional(),
  sort: z.enum(["newest", "oldest", "largest"]).optional(),
});

export const adminArchiveDecisionSchema = z.object({
  all: z.boolean().optional(),
  archivedIds: z.array(z.string().min(1).max(100)).max(5000).optional(),
  allowView: z.boolean().optional(),
  allowDownload: z.boolean().optional(),
  durationDays: z.coerce.number().int().min(1).max(3650).optional(),
  decisionNote: z.string().max(500).optional(),
});
