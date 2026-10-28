#!/usr/bin/env node
/**
 * Seed / list administrator vaults.
 *
 * Why this exists
 * ---------------
 * Admin access used to require editing `ADMIN_VAULT_IDS` in the hosting
 * dashboard and redeploying. `Vault.isAdmin` lets the database decide instead,
 * and this script is the one place that writes it.
 *
 * The script reads a small JSON file that holds the plaintext passwords, hashes
 * them with bcrypt, and upserts the matching vault documents. Passwords are
 * never stored in MongoDB in plaintext and never committed to git: the real
 * file is gitignored, the committed `adminVaults.example.json` is only a
 * template.
 *
 * File format
 * -----------
 *   {
 *     "vaults": [
 *       { "vaultId": "VAULT-AAAA-BBBB", "name": "Admin Vault", "password": "..." }
 *     ]
 *   }
 *
 * Usage (from backend/)
 *   npm run admin:vaults:list            # show IDs + passwords + DB status
 *   npm run admin:vaults                 # create/update every listed vault
 *   node scripts/seedAdminVaults.js --dry-run
 *   node scripts/seedAdminVaults.js --file ./scripts/other.json
 *   node scripts/seedAdminVaults.js --init   # create adminVaults.json
 *   node scripts/seedAdminVaults.js --revoke VAULT-AAAA-BBBB
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { env } from "../src/config/config.js";
import { Vault } from "../src/models/Vault.js";
import { hashPassword, verifyPassword } from "../src/utils/password.js";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = path.join(SCRIPT_DIR, "adminVaults.json");
const EXAMPLE_FILE = path.join(SCRIPT_DIR, "adminVaults.example.json");

const VAULT_ID_PATTERN = /^VAULT-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const MIN_PASSWORD_LENGTH = 8;

function parseArgs(argv) {
  const args = { list: false, dryRun: false, init: false, help: false, file: DEFAULT_FILE, revoke: [] };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--list") args.list = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--init") args.init = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg === "--file") {
      const value = argv[i + 1];
      if (!value) throw new Error("--file needs a path");
      args.file = path.resolve(process.cwd(), value);
      i += 1;
    } else if (arg === "--revoke") {
      const value = argv[i + 1];
      if (!value) throw new Error("--revoke needs a vault ID");
      args.revoke.push(value.trim());
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return args;
}

function usage() {
  console.log(`
Seed / list administrator vaults.

  npm run admin:vaults:list              list vault IDs, passwords and DB state
  npm run admin:vaults                   create/update every vault in the file
  node scripts/seedAdminVaults.js --dry-run
  node scripts/seedAdminVaults.js --file ./scripts/other.json
  node scripts/seedAdminVaults.js --init          create adminVaults.json
  node scripts/seedAdminVaults.js --revoke VAULT-AAAA-BBBB

The list file is gitignored. See adminVaults.example.json for the format.
`.trim());
}

function initFile() {
  if (fs.existsSync(DEFAULT_FILE)) {
    console.log(`Already exists: ${path.relative(process.cwd(), DEFAULT_FILE)}`);
    return;
  }
  fs.copyFileSync(EXAMPLE_FILE, DEFAULT_FILE);
  console.log(`Created ${path.relative(process.cwd(), DEFAULT_FILE)} from the example template.`);
  console.log("Edit it with your real admin vault IDs and passwords, then run `npm run admin:vaults`.");
}

function loadEntries(file) {
  if (!fs.existsSync(file)) {
    throw new Error(
      `Vault list not found: ${file}\n` +
        "Run `node scripts/seedAdminVaults.js --init` to create it from the example template.",
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Could not parse ${file}: ${error.message}`);
  }

  const raw = Array.isArray(parsed) ? parsed : parsed.vaults;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${file} must contain a non-empty "vaults" array`);
  }

  const seen = new Set();
  return raw.map((entry, index) => {
    const position = `entry #${index + 1}`;
    if (!entry || typeof entry !== "object") throw new Error(`${position} is not an object`);

    const vaultId = String(entry.vaultId || "").trim().toUpperCase();
    const password = String(entry.password || "");
    const name = String(entry.name || "Admin Vault").trim();

    if (!VAULT_ID_PATTERN.test(vaultId)) {
      throw new Error(`${position}: vaultId "${entry.vaultId}" must look like VAULT-XXXX-XXXX`);
    }
    if (seen.has(vaultId)) throw new Error(`${position}: duplicate vaultId ${vaultId}`);
    seen.add(vaultId);

    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`${position} (${vaultId}): password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }

    return { vaultId, name, password };
  });
}

async function printList(entries, file) {
  const ids = entries.map((entry) => entry.vaultId);
  const existing = await Vault.find({ vaultId: { $in: ids } }).select(
    "vaultId name isAdmin destroyedAt media",
  );
  const byId = new Map(existing.map((vault) => [vault.vaultId, vault]));

  console.log(`\nAdmin vaults in ${path.relative(process.cwd(), file)}\n`);

  for (const entry of entries) {
    const vault = byId.get(entry.vaultId);
    let state;
    if (!vault) state = "missing (will be created)";
    else if (vault.destroyedAt) state = "destroyed (will be skipped)";
    else if (!vault.isAdmin) state = "exists, not admin (will be promoted)";
    else state = `admin, ${(vault.media || []).length} media`;

    console.log(`  ${entry.vaultId}  ${entry.password}`);
    console.log(`    name: ${vault?.name || entry.name}`);
    console.log(`    db:   ${state}`);
  }

  return byId;
}

async function seed(entries, { dryRun }) {
  if (!env.mongoUri) throw new Error("MONGO_URI is not set (see backend/.env)");

  const summary = { created: 0, updated: 0, unchanged: 0, skipped: 0 };

  for (const entry of entries) {
    const vault = await Vault.findOne({ vaultId: entry.vaultId });

    if (vault?.destroyedAt) {
      console.log(`skip   ${entry.vaultId}  destroyed vaults are never revived`);
      summary.skipped += 1;
      continue;
    }

    if (!vault) {
      if (dryRun) {
        console.log(`create ${entry.vaultId}  (dry run)`);
        summary.created += 1;
        continue;
      }

      await Vault.create({
        vaultId: entry.vaultId,
        name: entry.name,
        description: "",
        password: await hashPassword(entry.password),
        themeColor: "#ffffff",
        media: [],
        status: "active",
        isAdmin: true,
        pendingExpiresAt: null,
        security: {
          biometricRequired: false,
          webauthnUserId: null,
          recoveryCodeHashes: [],
          failedAttempts: 0,
          lockedUntil: null,
        },
      });
      console.log(`create ${entry.vaultId}  ${entry.name}`);
      summary.created += 1;
      continue;
    }

    const check = await verifyPassword(entry.password, vault.password);
    const passwordMatches = check.valid;
    // A legacy plaintext password also "matches" but must be upgraded.
    const needsHash = !passwordMatches || check.needsRehash;
    const needsWrite = needsHash || !vault.isAdmin || Boolean(vault.security?.lockedUntil);

    if (!needsWrite) {
      console.log(`ok     ${entry.vaultId}  already an admin, password unchanged`);
      summary.unchanged += 1;
      continue;
    }

    const changes = [];
    if (!passwordMatches) changes.push("password");
    else if (check.needsRehash) changes.push("rehash plaintext password");
    if (!vault.isAdmin) changes.push("isAdmin");
    if (vault.security?.lockedUntil) changes.push("unlock");

    if (dryRun) {
      console.log(`update ${entry.vaultId}  (${changes.join(", ")}) (dry run)`);
      summary.updated += 1;
      continue;
    }

    if (needsHash) vault.password = await hashPassword(entry.password);
    vault.isAdmin = true;
    vault.security.failedAttempts = 0;
    vault.security.lockedUntil = null;
    await vault.save();

    console.log(`update ${entry.vaultId}  (${changes.join(", ")})`);
    summary.updated += 1;
  }

  return summary;
}

async function revoke(ids, { dryRun }) {
  for (const id of ids) {
    const vaultId = id.toUpperCase();
    const vault = await Vault.findOne({ vaultId });
    if (!vault) {
      console.log(`skip   ${vaultId}  not found`);
      continue;
    }
    if (!vault.isAdmin) {
      console.log(`ok     ${vaultId}  already not an admin`);
      continue;
    }
    if (dryRun) {
      console.log(`revoke ${vaultId}  (dry run)`);
      continue;
    }
    vault.isAdmin = false;
    await vault.save();
    console.log(`revoke ${vaultId}  admin access removed`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    usage();
    return;
  }

  if (args.init) {
    initFile();
    return;
  }

  if (!env.mongoUri) throw new Error("MONGO_URI is not set (see backend/.env)");
  await mongoose.connect(env.mongoUri);

  if (args.revoke.length > 0) {
    await revoke(args.revoke, { dryRun: args.dryRun });
    return;
  }

  const entries = loadEntries(args.file);

  if (args.list) {
    await printList(entries, args.file);
    console.log(
      `\n${entries.length} vault(s) in ${path.relative(process.cwd(), args.file)}. ` +
        "Passwords are shown because this file is the source of truth and is gitignored.",
    );
    return;
  }

  console.log(
    `Syncing ${entries.length} vault(s) from ${path.relative(process.cwd(), args.file)}` +
      (args.dryRun ? " [dry run]" : ""),
  );
  const summary = await seed(entries, { dryRun: args.dryRun });
  console.log(
    `\ncreated ${summary.created}, updated ${summary.updated}, ` +
      `unchanged ${summary.unchanged}, skipped ${summary.skipped}`,
  );
}

main()
  .catch((error) => {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
