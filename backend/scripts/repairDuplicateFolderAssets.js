#!/usr/bin/env node
/**
 * Repair assets uploaded before the duplicate-folder fix.
 *
 * Why this exists
 * ---------------
 * Older upload signatures included both `folder` and the fully-qualified
 * `public_id`. Cloudinary treats those as `folder + "/" + public_id`, so assets
 * landed at:
 *
 *   media-vault/<vaultId>/media-vault/<vaultId>/<name>
 *
 * while the upload job and the vault media document recorded:
 *
 *   media-vault/<vaultId>/<name>
 *
 * That made `findResource()` return 404 and every completion request answered
 * `ASSET_NOT_READY` forever. This script renames the doubled assets back to the
 * canonical path, updates the vault/media references, then finalizes any jobs
 * that are still waiting.
 *
 * Usage (from backend/):
 *   node scripts/repairDuplicateFolderAssets.js            # dry run
 *   node scripts/repairDuplicateFolderAssets.js --apply    # perform changes
 */
import "dotenv/config";
import mongoose from "mongoose";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../src/config/config.js";
import { UploadJob } from "../src/models/UploadJob.js";
import { Vault } from "../src/models/Vault.js";
import { finalizeJob, folderForVault } from "../src/services/uploadJobService.js";

const APPLY = process.argv.includes("--apply");

cloudinary.config({
  cloud_name: env.cloudinaryCloudName,
  api_key: env.cloudinaryApiKey,
  api_secret: env.cloudinaryApiSecret,
});

/** media-vault/<id>/media-vault/<id>/<rest> -> media-vault/<id>/<rest> */
function canonicalPublicId(publicId) {
  if (typeof publicId !== "string") return null;
  const match = publicId.match(/^(media-vault\/[^/]+)\/\1\/(.+)$/);
  return match ? `${match[1]}/${match[2]}` : null;
}

function resourceTypeFor(job) {
  return job.resourceType === "video" ? "video" : "image";
}

async function assetExists(publicId, resourceType) {
  try {
    await cloudinary.api.resource(publicId, { resource_type: resourceType });
    return true;
  } catch (error) {
    const status = Number(error?.error?.http_code || error?.http_code || 0);
    if (status === 404) return false;
    throw error;
  }
}

async function renameAsset(from, to, resourceType) {
  console.log(`  rename [${resourceType}] ${from}\n         -> ${to}`);
  if (!APPLY) return null;
  return cloudinary.uploader.rename(from, to, {
    resource_type: resourceType,
    type: "upload",
    invalidate: true,
    overwrite: false,
  });
}

const summary = { jobs: 0, media: 0, renamed: 0, finalized: 0, skipped: 0, failed: 0 };

async function repairJob(job) {
  const folder = folderForVault(job.vaultId);
  const canonical = job.publicId;
  if (typeof canonical !== "string" || !canonical.startsWith(`${folder}/`)) return;
  // `folder` is a prefix of `publicId`, so Cloudinary stored the asset at the
  // path below when the old signature also sent `folder` explicitly.
  const storedAt = `${folder}/${canonical}`;

  console.log(`JOB ${job.jobId} (${job.status}) ${job.fileName}`);
  summary.jobs += 1;

  const canonicalExists = await assetExists(canonical, resourceTypeFor(job)).catch(() => false);
  if (canonicalExists) {
    console.log(`  canonical asset already exists: ${canonical}`);
  } else {
    const doubledExists = await assetExists(storedAt, resourceTypeFor(job)).catch(() => false);
    if (!doubledExists) {
      console.log(`  no asset at either path — leaving for the sweeper`);
      summary.skipped += 1;
      return;
    }
    await renameAsset(storedAt, canonical, resourceTypeFor(job));
    summary.renamed += 1;
  }

  if (["uploaded", "finalizing", "stalled", "retrying"].includes(job.status)) {
    if (!APPLY) {
      console.log(`  would finalize job ${job.jobId}`);
      return;
    }
    try {
      await finalizeJob(job);
      summary.finalized += 1;
      console.log(`  finalized`);
    } catch (error) {
      summary.failed += 1;
      console.log(`  finalize failed: ${error.message}`);
    }
  }
}

async function repairVaultMedia(vault) {
  for (const media of vault.media || []) {
    const canonical = canonicalPublicId(media.cloudinaryPublicId);
    if (!canonical) continue;
    const resourceType = media.resourceType === "video" || media.type === "video" ? "video" : "image";

    console.log(
      `MEDIA ${vault.vaultId} ${media._id} ${media.name}: ${media.cloudinaryPublicId} -> ${canonical}`,
    );
    summary.media += 1;

    const canonicalExists = await assetExists(canonical, resourceType).catch(() => false);
    if (!canonicalExists) {
      await renameAsset(media.cloudinaryPublicId, canonical, resourceType);
      summary.renamed += 1;
    }

    if (APPLY) {
      const result = await cloudinary.api.resource(canonical, { resource_type: resourceType });
      await Vault.updateOne(
        { vaultId: vault.vaultId, "media._id": media._id },
        {
          $set: {
            "media.$.cloudinaryPublicId": canonical,
            ...(result?.secure_url ? { "media.$.url": result.secure_url } : {}),
          },
        },
      );
    }
  }
}

async function main() {
  if (!env.cloudinaryCloudName || !env.mongoUri) {
    throw new Error("MONGO_URI and CLOUDINARY_* must be set (see backend/.env)");
  }

  await mongoose.connect(env.mongoUri);
  console.log(APPLY ? "MODE: apply" : "MODE: dry run (pass --apply to change anything)");

  const vaults = await Vault.find({}).select("vaultId name media");
  for (const vault of vaults) await repairVaultMedia(vault);

  // Only jobs that are still waiting on a lookup can be repaired. Completed
  // jobs already have media rows (handled above).
  const jobs = await UploadJob.find({
    status: { $in: ["uploaded", "finalizing", "stalled", "retrying"] },
  });
  for (const job of jobs) await repairJob(job);

  console.log("\nSummary:", summary);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
