import { connectDatabase } from "../config/db.js";
import { ensureDefaultAccount } from "../services/storageAccountService.js";

let defaultAccountReady = false;

export const dbMiddleware = async (req, res, next) => {
  try {
    await connectDatabase();
    if (!defaultAccountReady) {
      try {
        await ensureDefaultAccount();
      } catch (error) {
        // Never block API traffic because the env account could not be recorded.
        console.warn("[storage] Could not ensure the default storage account:", error.message);
      }
      defaultAccountReady = true;
    }
    next();
  } catch (err) {
    console.error("Database connection error in middleware:", err);
    res.status(503).json({
      success: false,
      message: "Database connection failed. Please try again later.",
      code: "DB_CONNECTION_ERROR",
    });
  }
};
