import crypto from "crypto";
import express from "express";
import { env } from "../config/config.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError, featureNotConfigured } from "../utils/errors.js";
import { sweep } from "../services/sweeper.js";

const router = express.Router();

function assertCronSecret(req) {
  if (!env.cronSecret) throw featureNotConfigured("The internal sweeper endpoint");
  const header = req.headers.authorization || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const provided = bearer || String(req.headers["x-cron-secret"] || "");
  const expected = String(env.cronSecret);
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError("Invalid cron secret", 401, "UNAUTHORIZED");
  }
}

const handleSweep = asyncHandler(async (req, res) => {
  assertCronSecret(req);
  const summary = await sweep({ budgetMs: 25000, finalizeLimit: 25 });
  res.json({ success: true, summary, ranAt: new Date().toISOString() });
});

// Vercel Cron issues GET requests; manual/cron jobs may use POST.
router.get("/sweep", handleSweep);
router.post("/sweep", handleSweep);

export { router as internalRoutes };
