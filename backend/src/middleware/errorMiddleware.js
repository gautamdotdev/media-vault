export const errorMiddleware = (err, req, res, next) => {
  // Detect Cloudinary SDK errors — they carry `http_code` instead of `statusCode`
  let statusCode =
    res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
  if (err.statusCode) statusCode = err.statusCode;
  if (err.http_code) statusCode = err.http_code;

  // Build user-friendly messages for known upstream errors
  let message = err.message || "Internal Server Error";
  if (err.code === "ERR_JWT_EXPIRED") {
    statusCode = 401;
    message = "Session expired. Please unlock the vault again.";
  } else if (
    err.code === "ERR_JWT_INVALID" ||
    err.code === "ERR_JWS_INVALID" ||
    err.code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED"
  ) {
    statusCode = 401;
    message = "Invalid session. Please unlock the vault again.";
  }
  if (statusCode === 413 || (message && message.includes("413"))) {
    statusCode = 413;
    message =
      "File too large — Cloudinary rejected the upload. Please use a smaller file.";
  }

  console.error(`[Error] ${req.method} ${req.url}:`, {
    message,
    stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
  });

  res.status(statusCode).json({
    success: false,
    message,
  });
};
