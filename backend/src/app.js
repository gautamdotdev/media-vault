import cors from "cors";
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
import { dbMiddleware } from "./middleware/dbMiddleware.js";
import { errorMiddleware } from "./middleware/errorMiddleware.js";
import { generalLimiter } from "./middleware/rateLimiters.js";
import mongoose from "mongoose";

const app = express();

// Vercel terminates TLS in front of the function; rate limiting needs the
// forwarded client IP rather than the proxy address.
app.set("trust proxy", 1);

// Security and utility middleware
const exactOrigins = new Set([
  "http://localhost:5173",
  process.env.FRONTEND_URL,
].filter(Boolean));

const isPreviewOrigin = (origin) => 
  origin.startsWith("https://media-vault-") && origin.endsWith(".vercel.app");

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || exactOrigins.has(origin) || isPreviewOrigin(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  }),
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Health check (public, no DB required)
app.get(["/health", "/api/health"], (_req, res) => {
  const dbStatus = mongoose.connection.readyState === 1;
  res.json({
    success: true,
    message: dbStatus
      ? "Media Vault backend is healthy"
      : "Backend is up, but DB is disconnected",
    dbStatus: dbStatus ? "connected" : "disconnected",
    timestamp: new Date().toISOString(),
  });
});

// API Routes - mount in order: literal routes before wildcard :vaultId
app.use("/api", generalLimiter);
app.use("/api", dbMiddleware);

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
app.use("/api/biometric", biometricRoutes);

// 404 handler (Express 5 compatible)
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// Error handler
app.use(errorMiddleware);

export { app };
export default app;
