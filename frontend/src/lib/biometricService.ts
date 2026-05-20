/**
 * Biometric Authentication Service
 * Uses WebAuthn API for fingerprint/face recognition verification
 */

const BIOMETRIC_CREDENTIAL_ID_KEY = "vaultdrop-biometric-credentialId";
const BIOMETRIC_USER_ID_KEY = "vaultdrop-biometric-userId";

export interface BiometricRegistration {
  credentialId: string;
  publicKey: string;
  counter: number;
  transports?: AuthenticatorTransport[];
}

/**
 * Check if the device supports biometric authentication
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
 * Register device biometric for future authentication
 */
export async function registerBiometric(): Promise<void> {
  try {
    const available = await isBiometricAvailable();
    if (!available) {
      throw new Error(
        "Biometric authentication is not available on this device",
      );
    }

    const userId = new Uint8Array(16);
    crypto.getRandomValues(userId);
    const userIdStr = Array.from(userId)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const credentialCreationOptions: CredentialCreationOptions = {
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: {
          name: "VaultDrop",
          id: window.location.hostname,
        },
        user: {
          id: userId,
          name: `vaultdrop-user-${userIdStr}`,
          displayName: "VaultDrop User",
        },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" }, // ES256
          { alg: -257, type: "public-key" }, // RS256
        ],
        timeout: 60000,
        attestation: "none",
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "preferred",
          residentKey: "preferred",
        },
      },
    };

    const credential = (await navigator.credentials.create(
      credentialCreationOptions,
    )) as PublicKeyCredential | null;

    if (!credential) {
      throw new Error("Failed to create biometric credential");
    }

    const credentialId = Array.from(
      new Uint8Array(credential.id as unknown as ArrayBuffer),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    localStorage.setItem(BIOMETRIC_CREDENTIAL_ID_KEY, credentialId);
    localStorage.setItem(BIOMETRIC_USER_ID_KEY, userIdStr);
  } catch (error) {
    console.error("Biometric registration error:", error);
    throw error;
  }
}

/**
 * Verify biometric (fingerprint/face recognition)
 * This prompts the user to authenticate with their biometric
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
      throw new Error("Biometric not registered. Please register first.");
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
        userVerification: "preferred",
      },
    };

    const assertion = (await navigator.credentials.get(
      assertionOptions,
    )) as PublicKeyCredential | null;

    if (!assertion) {
      return false;
    }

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
  return !!localStorage.getItem(BIOMETRIC_CREDENTIAL_ID_KEY);
}

/**
 * Clear biometric registration
 */
export function clearBiometricRegistration(): void {
  localStorage.removeItem(BIOMETRIC_CREDENTIAL_ID_KEY);
  localStorage.removeItem(BIOMETRIC_USER_ID_KEY);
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
