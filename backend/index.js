import "./src/config/config.js";
import app from "./src/app.js";
import { connectDatabase } from "./src/config/db.js";
import { env } from "./src/config/config.js";
import { ensureDefaultAccount } from "./src/services/storageAccountService.js";
import {
  startInternalSweeper,
  stopInternalSweeper,
} from "./src/services/sweeper.js";

const startServer = async () => {
  try {
    // In local development, we connect to DB and start the listener.
    // In Vercel, the app is exported and Vercel handles the execution,
    // but the DB is connected lazily by `dbMiddleware`.
    if (!env.isVercel) {
      await connectDatabase();
      await ensureDefaultAccount().catch((error) => {
        console.warn("[storage] Could not ensure the default storage account:", error.message);
      });

      if (env.enableInternalSweeper) {
        startInternalSweeper();
        console.log("[Server] Internal upload/archive sweeper started");
      }

      const port = env.port || 5000;
      const server = app.listen(port, () => {
        console.log(
          `\x1b[32m[Server]\x1b[0m Media Vault backend running on http://localhost:${port}`,
        );
      });

      const shutdown = (signal) => {
        console.log(`[Server] ${signal} received — shutting down`);
        stopInternalSweeper();
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(1), 10000).unref();
      };
      process.once("SIGINT", () => shutdown("SIGINT"));
      process.once("SIGTERM", () => shutdown("SIGTERM"));
    } else {
      // Vercel environment: connection is handled by dbMiddleware.
      console.log("Running in Vercel environment");
    }
  } catch (err) {
    console.error("\x1b[31m[Critical]\x1b[0m Failed to start server:", err);
    if (!env.isVercel) {
      process.exit(1);
    }
  }
};

startServer();

// Export for Vercel
export default app;
