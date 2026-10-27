import { ArchivedMedia } from "../models/ArchivedMedia.js";
import { ArchiveGrant } from "../models/ArchiveGrant.js";
import { ArchiveRequest } from "../models/ArchiveRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError, featureNotConfigured } from "../utils/errors.js";
import { buildRequestContext } from "../utils/requestContext.js";
import { features } from "../config/config.js";
import {
  archiveSummary,
  findActiveGrant,
  listArchiveForVault,
  recordArchiveAccess,
  resolveArchiveAccess,
  serializeGrant,
  serializeRequest,
} from "../services/archiveService.js";

function assertArchiveEnabled() {
  if (!features.archive) throw featureNotConfigured("The media archive");
}

export const getArchiveSummary = asyncHandler(async (req, res) => {
  assertArchiveEnabled();
  const summary = await archiveSummary(req.vaultId);
  res.json({ success: true, archive: summary });
});

export const getArchiveItems = asyncHandler(async (req, res) => {
  assertArchiveEnabled();
  const grant = await findActiveGrant(req.vaultId);
  if (!grant) {
    throw new AppError(
      "Backup access has not been granted for this vault. Request access from the administrator.",
      403,
      "GRANT_REQUIRED",
    );
  }
  const query = req.validatedQuery ?? req.query;
  const result = await listArchiveForVault(req.vaultId, {
    page: query.page,
    limit: query.limit,
    search: query.search,
    type: query.type,
    ids: grant.all ? null : grant.archivedIds || [],
  });

  res.json({
    success: true,
    items: result.items,
    pagination: result.pagination,
    grant: serializeGrant(grant),
  });
});

export const getArchiveItemAccess = asyncHandler(async (req, res) => {
  assertArchiveEnabled();
  const grant = await findActiveGrant(req.vaultId);
  const archived = await ArchivedMedia.findOne({
    _id: req.params.archivedId,
    vaultId: req.vaultId,
    status: "archived",
  });
  if (!archived) throw new AppError("Archived item not found", 404, "ARCHIVE_NOT_FOUND");

  const query = req.validatedQuery ?? req.query;
  const mode = query.mode === "download" ? "download" : "view";
  const access = await resolveArchiveAccess({ archived, grant, mode });
  await recordArchiveAccess({
    archived,
    grant,
    mode,
    req,
    vaultId: req.vaultId,
  });

  res.json({
    success: true,
    access: { ...access, item: { id: String(archived._id), name: archived.name, type: archived.type } },
  });
});

export const createArchiveRequest = asyncHandler(async (req, res) => {
  assertArchiveEnabled();
  const existing = await ArchiveRequest.findOne({ vaultId: req.vaultId, status: "pending" });
  if (existing) {
    return res.json({ success: true, request: serializeRequest(existing), existing: true });
  }

  const context = buildRequestContext(req);
  const scope = req.body.scope || { type: "all", archivedIds: [] };
  if (scope.type === "selected" && !(scope.archivedIds || []).length) {
    throw new AppError("Select at least one archived item", 400, "VALIDATION_ERROR");
  }

  let request;
  try {
    request = await ArchiveRequest.create({
      vaultId: req.vaultId,
      scope: {
        type: scope.type,
        archivedIds: scope.type === "selected" ? scope.archivedIds || [] : [],
      },
      note: String(req.body.note || "").slice(0, 500),
      status: "pending",
      requestedBy: { deviceId: context.device?.deviceId || null, ip: context.ip || null },
    });
  } catch (error) {
    if (error?.code === 11000) {
      const pending = await ArchiveRequest.findOne({ vaultId: req.vaultId, status: "pending" });
      return res.json({ success: true, request: serializeRequest(pending), existing: true });
    }
    throw error;
  }

  res.status(201).json({ success: true, request: serializeRequest(request) });
});

export const cancelArchiveRequest = asyncHandler(async (req, res) => {
  assertArchiveEnabled();
  const request = await ArchiveRequest.findOne({
    _id: req.params.requestId,
    vaultId: req.vaultId,
    status: "pending",
  });
  if (!request) throw new AppError("Pending request not found", 404, "REQUEST_NOT_FOUND");
  request.status = "cancelled";
  request.decidedAt = new Date();
  await request.save();
  res.json({ success: true, request: serializeRequest(request) });
});

export const listArchiveGrants = asyncHandler(async (req, res) => {
  assertArchiveEnabled();
  const grants = await ArchiveGrant.find({ vaultId: req.vaultId, revokedAt: null })
    .sort({ expiresAt: -1 })
    .limit(20);
  res.json({ success: true, grants: grants.map(serializeGrant) });
});
