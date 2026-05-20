/**
 * Biometric Authentication Service
 * Uses device's native biometric (fingerprint/Face ID)
 * No PIN needed - verifies your existing device biometric
 */

const BIOMETRIC_ENABLED_KEY = "vaultdrop-biometric-enabled";
const BIOMETRIC_CREDENTIAL_ID_KEY = "vaultdrop-biometric-credentialId";
const BIOMETRIC_VERIFY_SESSION_KEY = "vaultdrop-biometric-session";

/**
 * Check if device supports WebAuthn/biometric
 */
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    if (!window.PublicKeyCredential) {
      return false;
    }

    const available =
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return available;
  } catch (error) {
    console.error("Error checking biometric availability:", error);
    return false;
  }
}

/**
 * Register device biometric (one-time setup)
 * Creates a credential using your device's existing biometric
 */
export async function registerBiometric(): Promise<void> {
  try {
    const available = await isBiometricAvailable();
    if (!available) {
      throw new Error(
        "Biometric authentication is not available on this device",
      );
    }

    // Generate user ID
    const userId = new Uint8Array(16);
    crypto.getRandomValues(userId);

    const credentialCreationOptions: CredentialCreationOptions = {
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: {
          name: "VaultDrop",
          id: window.location.hostname,
        },
        user: {
          id: userId,
          name: "vaultdrop-user",
          displayName: "VaultDrop User",
        },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" },
          { alg: -257, type: "public-key" },
        ],
        timeout: 60000,
        attestation: "none",
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
      },
    };

    const credential = (await navigator.credentials.create(
      credentialCreationOptions,
    )) as PublicKeyCredential | null;

    if (!credential) {
      throw new Error(
        "Biometric setup cancelled. Please try again and approve the biometric prompt.",
      );
    }

    const credentialId = Array.from(
      new Uint8Array(credential.id as unknown as ArrayBuffer),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    localStorage.setItem(BIOMETRIC_CREDENTIAL_ID_KEY, credentialId);
    localStorage.setItem(BIOMETRIC_ENABLED_KEY, "true");
  } catch (error) {
    console.error("Biometric registration error:", error);
    throw error;
  }
}

/**
 * Verify biometric using your device's native authenticator
 * Your fingerprint, Face ID, or Windows Hello
 */
export async function verifyBiometric(): Promise<boolean> {
  try {
    const available = await isBiometricAvailable();
    if (!available) {
      throw new Error(
        "Biometric authentication is not available on this device",
      );
    }

    const credentialId = localStorage.getItem(BIOMETRIC_CREDENTIAL_ID_KEY);
    if (!credentialId) {
      throw new Error("Biometric not set up. Please register first.");
    }

    // Convert hex string back to Uint8Array
    const credIdArray = new Uint8Array(credentialId.length / 2);
    for (let i = 0; i < credentialId.length; i += 2) {
      credIdArray[i / 2] = parseInt(credentialId.substr(i, 2), 16);
    }

    const assertionOptions: CredentialRequestOptions = {
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [
          {
            id: credIdArray,
            type: "public-key",
            transports: ["internal"],
          },
        ],
        timeout: 60000,
        userVerification: "required",
      },
    };

    const assertion = (await navigator.credentials.get(
      assertionOptions,
    )) as PublicKeyCredential | null;

    if (!assertion) {
      throw new Error("Biometric verification cancelled or failed");
    }

    // Create verification session
    const token = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    sessionStorage.setItem(BIOMETRIC_VERIFY_SESSION_KEY, token);

    return true;
  } catch (error) {
    console.error("Biometric verification error:", error);
    throw error;
  }
}

/**
 * Check if biometric is registered for this device
 */
export function isBiometricRegistered(): boolean {
  return localStorage.getItem(BIOMETRIC_ENABLED_KEY) === "true";
}

/**
 * Clear biometric registration
 */
export function clearBiometricRegistration(): void {
  localStorage.removeItem(BIOMETRIC_CREDENTIAL_ID_KEY);
  localStorage.removeItem(BIOMETRIC_ENABLED_KEY);
  sessionStorage.removeItem(BIOMETRIC_VERIFY_SESSION_KEY);
}

/**
 * Get biometric registration status
 */
export async function getBiometricStatus(): Promise<{
  available: boolean;
  registered: boolean;
}> {
  return {
    available: await isBiometricAvailable(),
    registered: isBiometricRegistered(),
  };
}
