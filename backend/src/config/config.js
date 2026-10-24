import dotenv from "dotenv";

dotenv.config();

const requiredKeys = [
  "MONGO_URI",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];

const missing = requiredKeys.filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(
    `Missing required environment variable(s): ${missing.join(", ")}. ` +
      `Set them in Vercel Project Settings > Environment Variables.`,
  );
}

const isProduction = process.env.NODE_ENV === "production";
const sessionSecret =
  process.env.SESSION_SECRET ||
  (isProduction ? null : "dev-only-insecure-session-secret-change-me");

if (!sessionSecret) {
  throw new Error(
    "Missing required environment variable: SESSION_SECRET. " +
      "Generate one with `openssl rand -base64 48` and set it in your deployment.",
  );
}

const bcryptCost = Number(process.env.BCRYPT_COST || 12);
if (!Number.isInteger(bcryptCost) || bcryptCost < 10 || bcryptCost > 15) {
  throw new Error("BCRYPT_COST must be an integer between 10 and 15");
}

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  port: Number(process.env.PORT || 5000),
  mongoUri: process.env.MONGO_URI,
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME,
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY,
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  sessionSecret,
  bcryptCost,
  webauthnRpId: process.env.WEBAUTHN_RP_ID || "localhost",
  webauthnRpName: process.env.WEBAUTHN_RP_NAME || "Media Vault",
};
