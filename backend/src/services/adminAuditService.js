import { AdminAuditLog } from "../models/AdminAuditLog.js";
import { buildRequestContext } from "../utils/requestContext.js";

/**
 * Admin actions are audited separately from vault activity logs. Failures never
 * break the action itself.
 */
export async function recordAdminAudit(req, { action, target = null, details = {} } = {}) {
  try {
    const context = buildRequestContext(req);
    await AdminAuditLog.create({
      adminVaultId: req.admin?.vaultId || "unknown",
      action: String(action || "admin_action").slice(0, 100),
      target: {
        type: target?.type ? String(target.type).slice(0, 50) : null,
        id: target?.id ? String(target.id).slice(0, 200) : null,
      },
      details: sanitize(details),
      ip: context.ip,
      userAgent: context.device?.userAgent || null,
    });
  } catch (error) {
    console.warn("[admin-audit] Could not write audit entry:", error.message);
  }
}

function sanitize(value, depth = 0) {
  if (value == null) return null;
  if (depth > 3) return "[truncated]";
  if (typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return value.slice(0, 400);
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitize(item, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value).slice(0, 30)) {
      if (/(secret|password|token|key|credential)/i.test(key)) continue;
      out[key] = sanitize(item, depth + 1);
    }
    return out;
  }
  return null;
}

export function serializeAdminAudit(log) {
  const source = typeof log.toObject === "function" ? log.toObject() : log;
  return {
    id: String(source._id),
    adminVaultId: source.adminVaultId,
    action: source.action,
    target: source.target || { type: null, id: null },
    details: source.details || {},
    ip: source.ip || null,
    userAgent: source.userAgent || null,
    createdAt: source.createdAt,
  };
}

export async function listAdminAudit({ page = 1, limit = 25, action, adminVaultId } = {}) {
  const filter = {};
  if (action) filter.action = action;
  if (adminVaultId) filter.adminVaultId = adminVaultId;
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const [logs, total] = await Promise.all([
    AdminAuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    AdminAuditLog.countDocuments(filter),
  ]);
  return {
    logs: logs.map(serializeAdminAudit),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      hasMore: safePage * safeLimit < total,
    },
  };
}
