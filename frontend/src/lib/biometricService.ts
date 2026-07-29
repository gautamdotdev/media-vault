/**
 * Simple Device Biometric Verification
 * No registration, no storage, no backend
 * Just verify device's existing biometric to unlock vaults
 */

/**
 * Verify device biometric (fingerprint, Face ID, Windows Hello)
 * Uses your device's native biometric - nothing stored
 * Just prompts device and returns success/failure
 */
export async function verifyDeviceBiometric(): Promise<boolean> {
  try {
    console.log("[Biometric] Requesting device biometric...");

    // Check if device supports biometric
    if (!window.PublicKeyCredential) {
      throw new Error("Your device does not support biometric");
    }

    const isAvailable =
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!isAvailable) {
      throw new Error("Biometric is not available on this device");
    }

    console.log("[Biometric] Prompting for biometric verification...");

    // Create a random challenge
    const challenge = crypto.getRandomValues(new Uint8Array(32));

    // Request biometric verification from device
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: challenge,
        timeout: 60000,
        userVerification: "required",
        rpId: window.location.hostname,
      },
    });

    if (!assertion) {
      throw new Error("Biometric verification cancelled or failed");
    }

    console.log("[Biometric] ✓ Device biometric verified successfully!");
    return true;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Biometric verification failed";
    console.error("[Biometric] Error:", message);
    throw new Error(message);
  }
}
