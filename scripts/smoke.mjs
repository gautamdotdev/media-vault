#!/usr/bin/env node
/**
 * Smoke test for Media Vault API endpoints.
 * Run with: node scripts/smoke.mjs https://your-backend.vercel.app
 * Or locally: node scripts/smoke.mjs http://localhost:5000
 */

const BASE = process.argv[2];
if (!BASE) {
  console.error("Usage: node scripts/smoke.mjs <base-url>");
  console.error("Example: node scripts/smoke.mjs http://localhost:5000");
  process.exit(1);
}

const base = BASE.replace(/\/+$/, "");
const api = base + "/api";

async function show(method, path, options = {}) {
  const url = api + path;
  console.log(`\n${method} ${url}`);
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", ...options.headers },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    console.log(`  Status: ${res.status}`);
    console.log(`  Body: ${options.raw ? text : text.slice(0, 200)}`);
    return { status: res.status, text };
  } catch (e) {
    console.log(`  Error: ${e.message}`);
    return { status: 0, text: e.message };
  }
}

async function run() {
  console.log(`Testing against ${api}`);

  // 1. Health check - both /health and /api/health should work
  await show("GET", "/health");
  await show("GET", ""); // /api/health

  // 2. POST /api/vaults/access with invalid credentials - should return 401/404, NOT "endpoint not found"
  await show("POST", "/vaults/access", {
    body: { vaultId: "does-not-exist", password: "x" },
  });

  // 3. GET /api/vaults/access - should return 404 "endpoint not found" (method not allowed)
  await show("GET", "/vaults/access");

  // 4. Public share endpoint - should return 404 "not found" (vault doesn't exist), NOT "endpoint not found"
  await show("GET", "/public/vault/does-not-exist");

  // 5. GET /api/vaults?ids=... - should return empty vaults object
  await show("GET", "/vaults?ids=test");

  // 6. POST /api/uploads/sign without a session - must be rejected
  await show("POST", "/uploads/sign", {
    body: { vaultId: "TEST-AAAA-BBBB", fileName: "a.jpg", fileSize: 1024 },
  });

  // 7. Authenticated lifecycle: create -> sign upload -> delete
  const created = await show("POST", "/vaults", {
    body: { name: "smoke-test", password: "smoke-test-password" },
    raw: true,
  });
  let token = null;
  let vaultId = null;
  try {
    const parsed = JSON.parse(created.text);
    token = parsed.token;
    vaultId = parsed.vault?.id;
  } catch {
    /* ignore */
  }

  if (token && vaultId) {
    await show("POST", "/uploads/sign", {
      headers: { Authorization: `Bearer ${token}` },
      body: { vaultId, fileName: "a.jpg", fileSize: 1024 },
      raw: true,
    });
    await show("DELETE", `/vaults/${vaultId}`, {
      headers: { Authorization: `Bearer ${token}` },
      raw: true,
    });
  } else {
    console.log("  Skipping authenticated lifecycle checks (could not create vault)");
  }

  console.log("\n=== Summary ===");
  console.log("Check that:");
  console.log("  - POST /vaults/access returns 401/404 (wrong credentials), NOT 'API endpoint not found'");
  console.log("  - GET /vaults/access returns 'API endpoint not found' (correct - no GET route)");
  console.log("  - /public/vault/... returns 404 vault not found, NOT 'endpoint not found'");
  console.log("  - /uploads/sign without a session returns 401");
  console.log("  - authenticated create -> upload sign -> delete returns 2xx");
  console.log("  - /health and /api/health both return 200 OK");
}

run().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});