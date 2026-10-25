import { ActivityLog } from "../models/ActivityLog.js";
import { buildRequestContext } from "./requestContext.js";

const SENSITIVE_KEY = /(password|passwd|token|secret|hash|authorization|cookie|recovery|code|credential)/i;
const MAX_DETAIL_ITEMS = 25;

function sanitizeValue(value, depth = 0) {
  if (value == null) return null;
  if (depth > 4) return "[truncated]";
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.slice(0, 400);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.slice(0, MAX_DETAIL_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const output = {};
    Object.entries(value)
      .slice(0, 30)
      .forEach(([key, item]) => {
        if (SENSITIVE_KEY.test(key)) return;
        output[key] = sanitizeValue(item, depth + 1);
      });
    return output;
  }
  return null;
}

function normalizeActor(actor, contextDevice) {
  if (!actor) {
    return {
      type: "owner",
      name: "Vault owner",
      credentialId: null,
    };
  }
  if (typeof actor === "string") {
    return { type: "owner", name: actor.slice(0, 120), credentialId: null };
  }
  return {
    type: ["owner", "device", "shared-link", "system", "unknown"].includes(actor.type)
      ? actor.type
      : "owner",
    name: String(actor.name || contextDevice.name || "Vault owner").slice(0, 120),
    credentialId: actor.credentialId ? String(actor.credentialId).slice(0, 300) : null,
  };
}

/**
 * Persist an audit entry. Logging must never break the user-facing operation,
 * so failures are swallowed after a server-side warning.
 */
export async function recordActivity(req, payload) {
  try {
    const context = buildRequestContext(req);
    const device = {
      ...context.device,
      ...(payload.device || {}),
    };

    await ActivityLog.create({
      vaultId: payload.vaultId,
      action: payload.action,
      category: payload.category || "vault",
      severity: payload.severity || "info",
      status: payload.status || "success",
      summary: String(payload.summary || payload.action).slice(0, 500),
      actor: normalizeActor(payload.actor, device),
      ip: context.ip,
      location: payload.location || context.location,
      device,
      details: sanitizeValue(payload.details || {}),
    });
  } catch (error) {
    console.warn("[activity-log] Could not write audit entry:", error.message);
  }
}

export function normalizeActivityLog(log) {
  const source = typeof log.toObject === "function" ? log.toObject() : log;
  return {
    id: String(source._id),
    action: source.action,
    category: source.category,
    severity: source.severity,
    status: source.status,
    summary: source.summary,
    actor: source.actor || {},
    ip: source.ip || null,
    location: source.location || {},
    device: source.device || {},
    details: source.details || {},
    createdAt: source.createdAt,
  };
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
