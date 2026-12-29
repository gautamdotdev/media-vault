import cors from "cors";
import compression from "compression";
import express from "express";
import { vaultRoutes } from "./routes/vaultRoutes.js";
import {
  getSharedVault,
  getSharedVaultMedia,
} from "./controllers/vaultController.js";
import { validate } from "./middleware/validate.js";
import {
  getMediaQuerySchema,
  shareCodeParams,
} from "./schemas/vaultSchemas.js";
import { biometricRoutes } from "./routes/biometricRoutes.js";
import { uploadRoutes } from "./routes/uploadRoutes.js";
import { uploadJobRoutes } from "./routes/uploadJobRoutes.js";
import { archiveRoutes } from "./routes/archiveRoutes.js";
import { adminRoutes } from "./routes/adminRoutes.js";
import { internalRoutes } from "./routes/internalRoutes.js";
import { dbMiddleware } from "./middleware/dbMiddleware.js";
import { errorMiddleware } from "./middleware/errorMiddleware.js";
import { attachRateLimitSettings, generalLimiter } from "./middleware/rateLimiters.js";
import { getStorageSettingsDoc } from "./services/storageRouter.js";
import { env, getConfigProblems, isConfigValid } from "./config/config.js";
import mongoose from "mongoose";

const app = express();

// Vercel terminates TLS in front of the function; rate limiting needs the
// forwarded client IP rather than the proxy address.
app.set("trust proxy", 1);

// Security and utility middleware
// Normalize so values like "https://app.vercel.app/" (trailing slash) or with a
// path still match the Origin header sent by browsers (scheme + host only).
const normalizeOrigin = (value) => {
  if (!value) return null;
  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
};

const configuredOrigins = [
  // Local dev servers
  "http://localhost:5173",
  "http://localhost:4173",
  // Production frontend
  "https://mediavault-cyan.vercel.app",
  // Comma-separated list for additional deployments (optional)
  ...(process.env.FRONTEND_URLS || "").split(","),
  process.env.FRONTEND_URL,
]
  .map(normalizeOrigin)
  .filter(Boolean);

const allowedOrigins = new Set(configuredOrigins);

// Vercel preview deployments for this project, e.g.
// https://mediavault-git-feature-team.vercel.app
const previewOriginPattern =
  /^https:\/\/media-?vault-[a-z0-9-]+\.vercel\.app$/i;

const isAllowedOrigin = (origin) => {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return (
    allowedOrigins.has(normalized) || previewOriginPattern.test(normalized)
  );
};

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        console.warn(`[cors] Blocked request from origin: ${origin}`);
        callback(null, false);
      }
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "Accept",
      "Content-Range",
      "X-Unique-Upload-Id",
      "X-Client-Device-Id",
      "X-Client-Device-Name",
      "X-Client-Device-Type",
      "X-Client-Platform",
      "X-Client-Language",
      "X-Client-Timezone",
      "X-Client-Screen",
      "X-Admin-Token",
      "X-Admin-Reauth",
    ],
    exposedHeaders: ["X-Admin-Token"],
    credentials: true,
    maxAge: 86400,
    optionsSuccessStatus: 204,
  }),
);

app.use(compression({ level: 8, threshold: "1kb" }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Fail loudly but *inside* the app. Throwing during module evaluation makes
// Vercel answer with a header-less 500 page, which browsers surface as a CORS
// error. Returning a normal JSON response keeps CORS intact and tells you
// exactly which env var is missing.
app.use((req, res, next) => {
  if (isConfigValid) return next();
  res.status(500).json({
    success: false,
    message: "Backend is misconfigured. Check the server environment variables.",
    code: "CONFIG_ERROR",
    problems: getConfigProblems(),
    method: req.method,
    path: req.originalUrl,
  });
});

// Health check (public, no DB required)
app.get(["/health", "/api/health"], (_req, res) => {
  const dbStatus = mongoose.connection.readyState === 1;
  res.json({
    success: true,
    message: dbStatus
      ? "Media Vault backend is healthy"
      : "Backend is up, but DB is disconnected",
    dbStatus: dbStatus ? "connected" : "disconnected",
    configOk: isConfigValid,
    timestamp: new Date().toISOString(),
  });
});

// API Routes - mount in order: literal routes before wildcard :vaultId
app.use("/api", dbMiddleware);
app.use("/api", attachRateLimitSettings);
app.use("/api", generalLimiter);
app.get("/api/runtime-config", async (_req, res, next) => {
  try {
    const settings = await getStorageSettingsDoc();
    res.set("Cache-Control", "no-store");
    res.json({
      success: true,
      primaryServerUrl: settings.primaryServerUrl || null,
      secondaryServerUrl: settings.secondaryServerUrl || null,
      maxUploadFileBytes:
        settings.uploadMaxFileBytesOverride ?? env.maxUploadFileBytes,
    });
  } catch (error) {
    next(error);
  }
});

// Public share routes (no auth needed)
const publicRouter = express.Router();
publicRouter.get("/vault/:shareCode", validate({ params: shareCodeParams }), getSharedVault);
publicRouter.get(
  "/vault/:shareCode/media",
  validate({ params: shareCodeParams, query: getMediaQuerySchema }),
  getSharedVaultMedia,
);
app.use("/api/public", publicRouter);

// Other API routes
app.use("/api", vaultRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/uploads/jobs", uploadJobRoutes);
app.use("/api/archive", archiveRoutes);

// Admin responses must never be cached by browsers, proxies, or service workers.
app.use("/api/admin", (_req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("X-Robots-Tag", "noindex, nofollow");
  next();
});
app.use("/api/admin", adminRoutes);

// Cron/manual maintenance. Guarded by CRON_SECRET and never exposed in the UI.
app.use("/api/internal", internalRoutes);

app.use("/api/biometric", biometricRoutes);

// 404 handler (Express 5 compatible)
app.use((req, res) => {
  const pathWasRewritten = req.originalUrl === "/index.js";
  res.status(404).json({
    success: false,
    message: pathWasRewritten
      ? "The incoming path was rewritten to /index.js before reaching Express. " +
        "Remove the catch-all rewrites from vercel.json so request paths are preserved."
      : `API endpoint not found: ${req.method} ${req.originalUrl}`,
    ...(pathWasRewritten ? { code: "PATH_REWRITTEN" } : {}),
  });
});

// Error handler
app.use(errorMiddleware);

export { app };
export default app;
