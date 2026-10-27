/**
 * Typed application errors + shared error classification.
 *
 * Every failure the API deliberately surfaces uses AppError so the error
 * middleware can return a stable `code` without leaking internals.
 */

export class AppError extends Error {
  constructor(message, statusCode = 500, code = null, extra = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    Object.assign(this, extra);
  }
}

export const httpError = (statusCode, message, code = null) =>
  new AppError(message, statusCode, code);

export const featureNotConfigured = (feature) =>
  new AppError(
    `${feature} is not configured on this deployment.`,
    501,
    "FEATURE_NOT_CONFIGURED",
  );

export const notFound = (message = "Not found") => new AppError(message, 404, "NOT_FOUND");

export const storageFull = () =>
  new AppError(
    "Storage is temporarily full. Your files are queued; the administrator has been notified.",
    507,
    "STORAGE_FULL",
  );

const RETRYABLE_CLOUDINARY_CODES = new Set([408, 420, 429, 499, 500, 502, 503, 504]);

/**
 * Normalize a Cloudinary SDK error into one of:
 * RATE_LIMITED | QUOTA_EXCEEDED | AUTH_FAILED | NOT_FOUND | TRANSIENT | FATAL
 */
export function classifyCloudinaryError(error) {
  const status = Number(error?.http_code || error?.statusCode || error?.status || 0);
  const message = String(error?.message || "").toLowerCase();

  if (status === 401 || status === 403 || /invalid.*(api|signature|credential)/.test(message)) {
    return { code: "AUTH_FAILED", retryable: false, status };
  }
  if (status === 420 || status === 429 || /rate.?limit/.test(message)) {
    return { code: "RATE_LIMITED", retryable: true, status };
  }
  if (/quota|limit exceeded|storage limit|too many resources/.test(message)) {
    return { code: "QUOTA_EXCEEDED", retryable: false, status };
  }
  if (status === 404 || /not found/.test(message)) {
    return { code: "NOT_FOUND", retryable: false, status };
  }
  if (status === 0 || RETRYABLE_CLOUDINARY_CODES.has(status) || /timeout|network|socket/.test(message)) {
    return { code: "TRANSIENT", retryable: true, status };
  }
  return { code: "FATAL", retryable: false, status };
}

/** Client-reported upload failure classes. */
export function classifyUploadFailure({ status, code, message } = {}) {
  const normalizedCode = String(code || "").toUpperCase();
  if (normalizedCode === "REASSIGN" || normalizedCode === "QUOTA_EXCEEDED") {
    return { class: "reassign", retryable: true };
  }
  if (normalizedCode === "RESUMABLE") return { class: "resumable", retryable: true };
  if (normalizedCode === "AUTH" || status === 401 || status === 403) {
    return { class: "auth", retryable: true };
  }
  if (status === 408 || status === 429 || (status >= 500 && status < 600) || status === 0) {
    return { class: "transient", retryable: true };
  }
  const text = String(message || "").toLowerCase();
  if (/network|timeout|timed out|connection|socket|offline/.test(text)) {
    return { class: "transient", retryable: true };
  }
  if (status >= 400 && status < 500) return { class: "fatal", retryable: false };
  return { class: "transient", retryable: true };
}
