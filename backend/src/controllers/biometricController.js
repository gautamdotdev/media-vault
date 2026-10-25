import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { BiometricCredential } from "../models/BiometricCredential.js";
import { WebAuthnChallenge } from "../models/WebAuthnChallenge.js";
import { Vault } from "../models/Vault.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { createVaultToken } from "../utils/session.js";
import { env } from "../config/config.js";
import crypto from "crypto";
import { normalizeVault } from "../utils/vault.js";
import { recordActivity } from "../utils/activityLog.js";
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyRecoveryCode,
} from "../utils/password.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

function expectedOrigin(req) {
  const origins = new Set();
  if (env.frontendUrl) origins.add(env.frontendUrl);
  if (req.headers.origin) origins.add(req.headers.origin);
  if (!env.isProduction) {
    origins.add("http://localhost:5173");
    origins.add("http://localhost:4173");
  }
  return [...origins];
}

function assertVaultUsable(vault) {
  if (!vault) {
    const error = new Error("Vault not found");
    error.statusCode = 404;
    throw error;
  }
}

async function saveChallenge(vaultId, purpose, challenge) {
  await WebAuthnChallenge.deleteMany({ vaultId, purpose });
  await WebAuthnChallenge.create({
    vaultId,
    purpose,
    challenge,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
}

async function consumeChallenge(vaultId, purpose) {
  const record = await WebAuthnChallenge.findOneAndDelete({ vaultId, purpose });
  if (!record) {
    const error = new Error("Challenge expired. Start again.");
    error.statusCode = 400;
    throw error;
  }
  return record.challenge;
}

async function issueSession(vault) {
  return createVaultToken(vault.vaultId, {
    purpose: "session",
    amr: ["pwd", "webauthn"],
  });
}

function isLocked(vault) {
  return Boolean(
    vault.security?.lockedUntil &&
      new Date(vault.security.lockedUntil).getTime() > Date.now(),
  );
}

async function registerFailedAttempt(vault) {
  const security = vault.security || {};
  security.failedAttempts = (security.failedAttempts || 0) + 1;
  if (security.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    security.lockedUntil = new Date(Date.now() + LOCKOUT_MS);
    security.failedAttempts = 0;
  }
  vault.security = security;
  await vault.save();
}

async function clearFailedAttempts(vault) {
  if (!vault.security) return;
  vault.security.failedAttempts = 0;
  vault.security.lockedUntil = null;
  await vault.save();
}

// @desc    Begin WebAuthn registration for the authenticated vault
// @route   POST /api/biometric/register/options
export const beginRegistration = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  let recoveryCodes = [];
  if (!vault.security?.biometricRequired) {
    // Turning biometrics on from settings: enable the requirement, create the
    // WebAuthn user handle, and mint a first batch of recovery codes.
    vault.security = vault.security || {};
    vault.security.biometricRequired = true;
    if (!vault.security.webauthnUserId) {
      vault.security.webauthnUserId = crypto.randomBytes(32).toString("base64url");
    }
    if (!vault.security.recoveryCodeHashes?.length) {
      recoveryCodes = generateRecoveryCodes(8);
      vault.security.recoveryCodeHashes = await Promise.all(
        recoveryCodes.map(hashRecoveryCode),
      );
    }
    vault.status = "active";
    vault.pendingExpiresAt = null;
    await vault.save();
  }

  const existing = await BiometricCredential.find({ vaultId: vault.vaultId });

  const options = await generateRegistrationOptions({
    rpName: env.webauthnRpName,
    rpID: env.webauthnRpId,
    userID: Buffer.from(vault.security.webauthnUserId, "base64url"),
    userName: vault.vaultId,
    userDisplayName: vault.name,
    attestationType: "none",
    excludeCredentials: existing.map((cred) => ({
      id: cred.credentialId,
      transports: cred.transports,
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
  });

  await saveChallenge(vault.vaultId, "registration", options.challenge);

  res.json({ success: true, options, recoveryCodes });
});

// @desc    Verify a WebAuthn registration response and store the credential
// @route   POST /api/biometric/register/verify
export const finishRegistration = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  const challenge = await consumeChallenge(vault.vaultId, "registration");

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigin(req),
      expectedRPID: env.webauthnRpId,
      requireUserVerification: true,
    });
  } catch (error) {
    const wrapped = new Error(`Biometric registration failed: ${error.message}`);
    wrapped.statusCode = 400;
    throw wrapped;
  }

  if (!verification.verified || !verification.registrationInfo) {
    const error = new Error("Biometric registration could not be verified");
    error.statusCode = 400;
    throw error;
  }

  const { credential, credentialDeviceType, credentialBackedUp } =
    verification.registrationInfo;

  const credentialName = req.body.deviceName || "This device";

  await BiometricCredential.create({
    vaultId: vault.vaultId,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports || [],
    deviceName: credentialName,
    deviceType: credentialDeviceType === "multiDevice" ? "multiDevice" : "singleDevice",
    backedUp: Boolean(credentialBackedUp),
  });

  vault.status = "active";
  vault.pendingExpiresAt = null;
  vault.security.biometricRequired = true;
  await vault.save();

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "biometric_registered",
    category: "security",
    severity: "warning",
    status: "success",
    summary: `Biometric device registered — ${credentialName}`,
    actor: { type: "device", name: credentialName, credentialId: credential.id },
    details: {
      deviceType: credentialDeviceType,
      backedUp: Boolean(credentialBackedUp),
    },
  });

  res.status(201).json({
    success: true,
    message: "Biometric unlock enabled",
    vault: normalizeVault(vault),
  });
});

// @desc    Begin WebAuthn authentication (after password verification)
// @route   POST /api/biometric/authenticate/options
export const beginAuthentication = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  if (isLocked(vault)) {
    res.status(423);
    const retryAt = new Date(vault.security.lockedUntil).toISOString();
    throw new Error(`Too many failed attempts. Try again after ${retryAt}.`);
  }

  const credentials = await BiometricCredential.find({ vaultId: vault.vaultId });
  if (credentials.length === 0) {
    const error = new Error(
      "No biometric device is registered for this vault. Use your recovery code or password.",
    );
    error.statusCode = 409;
    throw error;
  }

  const options = await generateAuthenticationOptions({
    rpID: env.webauthnRpId,
    allowCredentials: credentials.map((cred) => ({
      id: cred.credentialId,
      transports: cred.transports,
    })),
    userVerification: "required",
  });

  await saveChallenge(vault.vaultId, "authentication", options.challenge);

  res.json({ success: true, options });
});

// @desc    Verify a WebAuthn assertion and issue a full vault session
// @route   POST /api/biometric/authenticate/verify
export const finishAuthentication = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  if (isLocked(vault)) {
    res.status(423);
    const retryAt = new Date(vault.security.lockedUntil).toISOString();
    throw new Error(`Too many failed attempts. Try again after ${retryAt}.`);
  }

  const challenge = await consumeChallenge(vault.vaultId, "authentication");
  const credentialId = req.body.response?.id;

  const stored = await BiometricCredential.findOne({
    vaultId: vault.vaultId,
    credentialId,
  });

  if (!stored) {
    await registerFailedAttempt(vault);
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_failed",
      category: "security",
      severity: "critical",
      status: "failed",
      summary: "Biometric unlock failed — unknown credential",
      actor: { type: "unknown", name: "Unknown visitor" },
      details: { method: "webauthn", reason: "unknown-credential" },
    });
    const error = new Error("Unknown biometric credential");
    error.statusCode = 401;
    throw error;
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: req.body.response,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigin(req),
      expectedRPID: env.webauthnRpId,
      credential: {
        id: stored.credentialId,
        publicKey: stored.publicKey,
        counter: stored.counter,
        transports: stored.transports,
      },
      requireUserVerification: true,
    });
  } catch (error) {
    await registerFailedAttempt(vault);
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_failed",
      category: "security",
      severity: "critical",
      status: "failed",
      summary: "Biometric unlock failed — assertion rejected",
      actor: { type: "unknown", name: "Unknown visitor" },
      details: { method: "webauthn", reason: "verification-error" },
    });
    const wrapped = new Error(`Biometric verification failed: ${error.message}`);
    wrapped.statusCode = 401;
    throw wrapped;
  }

  if (!verification.verified) {
    await registerFailedAttempt(vault);
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_failed",
      category: "security",
      severity: "critical",
      status: "failed",
      summary: "Biometric unlock failed — not verified",
      actor: { type: "unknown", name: "Unknown visitor" },
      details: { method: "webauthn", reason: "not-verified" },
    });
    const error = new Error("Biometric verification failed");
    error.statusCode = 401;
    throw error;
  }

  stored.counter = verification.authenticationInfo.newCounter;
  stored.lastUsedAt = new Date();
  if (req.body.deviceName) stored.deviceName = req.body.deviceName;
  await stored.save();

  await clearFailedAttempts(vault);
  const session = await issueSession(vault);

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "login_success",
    category: "security",
    severity: "success",
    status: "success",
    summary: "Vault unlocked with biometrics",
    actor: { type: "device", name: stored.deviceName, credentialId: stored.credentialId },
    details: { method: "webauthn", deviceType: stored.deviceType },
  });

  res.json({
    success: true,
    vault: normalizeVault(vault),
    token: session.token,
    expiresAt: session.expiresAt,
  });
});

// @desc    Use a single recovery code to unlock the vault
// @route   POST /api/biometric/recover
export const recoverWithCode = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  if (isLocked(vault)) {
    res.status(423);
    const retryAt = new Date(vault.security.lockedUntil).toISOString();
    throw new Error(`Too many failed attempts. Try again after ${retryAt}.`);
  }

  const code = normalizeRecoveryCode(req.body.recoveryCode);
  const hashes = vault.security?.recoveryCodeHashes || [];
  const index = await verifyRecoveryCode(code, hashes);

  if (index === -1) {
    await registerFailedAttempt(vault);
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_failed",
      category: "security",
      severity: "critical",
      status: "failed",
      summary: "Recovery code rejected",
      actor: { type: "unknown", name: "Unknown visitor" },
      details: { method: "recovery-code", reason: "invalid-code" },
    });
    const error = new Error("Invalid recovery code");
    error.statusCode = 401;
    throw error;
  }

  // Recovery codes are one-time use.
  hashes.splice(index, 1);
  vault.security.recoveryCodeHashes = hashes;
  if (hashes.length === 0) {
    vault.security.biometricRequired = false;
  }
  await vault.save();

  await clearFailedAttempts(vault);
  const session = await issueSession(vault);

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "login_success",
    category: "security",
    severity: "warning",
    status: "success",
    summary: "Vault unlocked with a recovery code",
    details: {
      method: "recovery-code",
      remainingRecoveryCodes: hashes.length,
    },
  });

  res.json({
    success: true,
    vault: normalizeVault(vault),
    token: session.token,
    expiresAt: session.expiresAt,
    remainingRecoveryCodes: hashes.length,
  });
});

// @desc    List registered biometric devices for the current vault
// @route   GET /api/biometric/status
export const getBiometricStatus = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  const credentials = await BiometricCredential.find({ vaultId: vault.vaultId });

  res.json({
    success: true,
    biometric: {
      required: Boolean(vault.security?.biometricRequired),
      hasRecoveryCodes: (vault.security?.recoveryCodeHashes?.length || 0) > 0,
      remainingRecoveryCodes: vault.security?.recoveryCodeHashes?.length || 0,
      credentials: credentials.map((cred) => ({
        credentialId: cred.credentialId,
        deviceName: cred.deviceName,
        deviceType: cred.deviceType,
        backedUp: cred.backedUp,
        lastUsedAt: cred.lastUsedAt,
        registeredAt: cred.createdAt,
      })),
    },
  });
});

// @desc    Remove a registered biometric device
// @route   DELETE /api/biometric/credentials/:credentialId
export const deleteCredential = asyncHandler(async (req, res) => {
  const { credentialId } = req.params;

  const credential = await BiometricCredential.findOneAndDelete({
    vaultId: req.vaultId,
    credentialId,
  });

  if (!credential) {
    const error = new Error("Biometric device not found");
    error.statusCode = 404;
    throw error;
  }

  const remaining = await BiometricCredential.countDocuments({ vaultId: req.vaultId });
  if (remaining === 0) {
    const vault = await Vault.findOne({ vaultId: req.vaultId });
    if (vault) {
      vault.security.biometricRequired = false;
      await vault.save();
    }
  }

  await recordActivity(req, {
    vaultId: req.vaultId,
    action: "biometric_device_removed",
    category: "security",
    severity: "warning",
    status: "success",
    summary: `Biometric device removed — ${credential.deviceName}`,
    details: {
      deviceName: credential.deviceName,
      remainingDevices: remaining,
    },
  });

  res.json({ success: true, remaining });
});

// @desc    Replace all recovery codes with a fresh batch (shown once)
// @route   POST /api/biometric/recovery-codes
export const regenerateRecoveryCodes = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  const codes = generateRecoveryCodes(8);
  vault.security.recoveryCodeHashes = await Promise.all(codes.map(hashRecoveryCode));
  await vault.save();

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "recovery_codes_regenerated",
    category: "security",
    severity: "warning",
    status: "success",
    summary: "Recovery codes regenerated — previous codes revoked",
    details: { count: codes.length },
  });

  res.json({ success: true, recoveryCodes: codes });
});

// @desc    Turn off biometric unlock and remove registered devices
// @route   DELETE /api/biometric
export const disableBiometric = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.vaultId });
  assertVaultUsable(vault);

  await BiometricCredential.deleteMany({ vaultId: vault.vaultId });
  await WebAuthnChallenge.deleteMany({ vaultId: vault.vaultId });

  vault.security.biometricRequired = false;
  vault.security.recoveryCodeHashes = [];
  vault.status = "active";
  vault.pendingExpiresAt = null;
  await vault.save();

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "biometric_disabled",
    category: "security",
    severity: "critical",
    status: "success",
    summary: "Biometric unlock disabled — all devices and recovery codes removed",
    details: { devicesRemoved: true, recoveryCodesRemoved: true },
  });

  res.json({ success: true, vault: normalizeVault(vault) });
});
