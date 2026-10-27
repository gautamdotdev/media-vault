#!/usr/bin/env node
/**
 * Guardrail: Media Vault never destroys Cloudinary assets.
 *
 * Deleting media archives it (rename to authenticated delivery) and keeps the
 * source asset. This script fails CI if a destroy call is reintroduced.
 *
 * Run from the repository root:
 *   node scripts/no-destroy-check.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative, resolve } from "node:path";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const targets = ["backend/src", "backend/index.js"];
const patterns = [
  { name: "uploader.destroy", regex: /\.destroy\s*\(/ },
  { name: "delete_resources", regex: /delete_resources/ },
  { name: "delete_folder", regex: /delete_folder/ },
  { name: "delete_by_token", regex: /delete_by_token/ },
  { name: "delete_all_resources", regex: /delete_all_resources/ },
];

const ignoredDirs = new Set(["node_modules", ".git", "dist", "dev-dist", "coverage"]);

function walk(path) {
  const stat = statSync(path);
  if (stat.isFile()) return [path];
  if (!stat.isDirectory()) return [];
  return readdirSync(path).flatMap((entry) => {
    if (ignoredDirs.has(entry)) return [];
    return walk(join(path, entry));
  });
}

const files = targets.flatMap((target) => {
  try {
    return walk(resolve(root, target));
  } catch {
    return [];
  }
});

const violations = [];
for (const file of files) {
  if (!/\.(js|mjs|cjs|ts|tsx)$/.test(file)) continue;
  const source = readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/);
  lines.forEach((line, index) => {
    // Comments are fine: the guardrail documents what must not be called.
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const pattern of patterns) {
      if (pattern.regex.test(line)) {
        violations.push({
          file: relative(root, file),
          line: index + 1,
          pattern: pattern.name,
          text: trimmed.slice(0, 200),
        });
      }
    }
  });
}

if (violations.length) {
  console.error("\x1b[31m[no-destroy-check] Cloudinary destroy calls are forbidden:\x1b[0m");
  for (const violation of violations) {
    console.error(`  ${violation.file}:${violation.line} (${violation.pattern})`);
    console.error(`    ${violation.text}`);
  }
  process.exit(1);
}

console.log(`\x1b[32m[no-destroy-check]\x1b[0m OK — scanned ${files.length} files, no destroy calls found.`);
