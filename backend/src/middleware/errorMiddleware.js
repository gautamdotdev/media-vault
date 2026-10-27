export const errorMiddleware = (err, req, res, next) => {
  void next;
  // Detect Cloudinary SDK errors — they carry `http_code` instead of `statusCode`
  let statusCode =
    res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
  if (err.statusCode) statusCode = err.statusCode;
  if (err.http_code) statusCode = err.http_code;

  // Build user-friendly messages for known upstream errors
  let message = err.message || "Internal Server Error";
  let code = err.code || null;
  if (err.code === "ERR_JWT_EXPIRED") {
    statusCode = 401;
    code = "SESSION_EXPIRED";
    message = "Session expired. Please unlock the vault again.";
  } else if (
    err.code === "ERR_JWT_INVALID" ||
    err.code === "ERR_JWS_INVALID" ||
    err.code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED"
  ) {
    statusCode = 401;
    code = "SESSION_INVALID";
    message = "Invalid session. Please unlock the vault again.";
  }
  if (statusCode === 413 || (message && message.includes("413"))) {
    statusCode = 413;
    code = code || "FILE_TOO_LARGE";
    message =
      "File too large — Cloudinary rejected the upload. Please use a smaller file.";
  }

  console.error(`[Error] ${req.method} ${req.url}:`, {
    message,
    code,
    stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
  });

  if (req.originalUrl?.startsWith("/api/admin")) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
  }

  const payload = { success: false, message };
  if (code) payload.code = code;
  if (err.retryable !== undefined) payload.retryable = Boolean(err.retryable);
  if (err.counts) payload.counts = err.counts;
  if (err.details) payload.details = err.details;
  if (err.problems && process.env.NODE_ENV !== "production") payload.problems = err.problems;

  res.status(statusCode).json(payload);
};
