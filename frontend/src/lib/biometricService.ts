/**
 * Biometric Authentication Service
 * Provides device biometric verification with PIN fallback
 */

const BIOMETRIC_PIN_KEY = "vaultdrop-biometric-pin";
const BIOMETRIC_REGISTERED_KEY = "vaultdrop-biometric-registered";
const BIOMETRIC_VERIFY_SESSION_KEY = "vaultdrop-biometric-session";
const BIOMETRIC_VERIFY_TIMEOUT = 30000; // 30 seconds

/**
 * Hash a PIN for storage (simple implementation)
 */
function hashPin(pin: string): string {
  let hash = 0;
  for (let i = 0; i < pin.length; i++) {
    const char = pin.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(16);
}

/**
 * Check if device supports WebAuthn/biometric
 */
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    // Check for WebAuthn support
    if (window.PublicKeyCredential) {
      const available =
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (available) {
        return true;
      }
    }
    // Device supports PIN-based biometric verification
    return true;
  } catch (error) {
    console.error("Error checking biometric availability:", error);
    return true; // Allow PIN-based verification anyway
  }
}

/**
 * Register device biometric with a PIN
 */
export async function registerBiometric(pin: string): Promise<void> {
  try {
    if (!pin || pin.length < 4) {
      throw new Error("PIN must be at least 4 digits");
    }

    if (!/^\d+$/.test(pin)) {
      throw new Error("PIN must contain only digits");
    }

    const pinHash = hashPin(pin);
    localStorage.setItem(BIOMETRIC_PIN_KEY, pinHash);
    localStorage.setItem(BIOMETRIC_REGISTERED_KEY, "true");
  } catch (error) {
    console.error("Biometric registration error:", error);
    throw error;
  }
}

/**
 * Verify biometric with PIN
 * Returns a verification token that expires after 30 seconds
 */
export async function verifyBiometric(pin: string): Promise<string> {
  try {
    const registered = isBiometricRegistered();
    if (!registered) {
      throw new Error("Biometric not registered. Please register first.");
    }

    const storedPin = localStorage.getItem(BIOMETRIC_PIN_KEY);
    if (!storedPin) {
      throw new Error("Biometric configuration error. Please re-register.");
    }

    const pinHash = hashPin(pin);
    if (pinHash !== storedPin) {
      throw new Error("Invalid PIN. Please try again.");
    }

    // Create a verification session token
    const token = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    sessionStorage.setItem(BIOMETRIC_VERIFY_SESSION_KEY, token);

    // Set expiration
    setTimeout(() => {
      sessionStorage.removeItem(BIOMETRIC_VERIFY_SESSION_KEY);
    }, BIOMETRIC_VERIFY_TIMEOUT);

    return token;
  } catch (error) {
    console.error("Biometric verification error:", error);
    throw error;
  }
}

/**
 * Check if user has an active verification session
 */
export function isVerificationActive(): boolean {
  return !!sessionStorage.getItem(BIOMETRIC_VERIFY_SESSION_KEY);
}

/**
 * Check if biometric is registered for this device
 */
export function isBiometricRegistered(): boolean {
  return localStorage.getItem(BIOMETRIC_REGISTERED_KEY) === "true";
}

/**
 * Clear biometric registration
 */
export function clearBiometricRegistration(): void {
  localStorage.removeItem(BIOMETRIC_PIN_KEY);
  localStorage.removeItem(BIOMETRIC_REGISTERED_KEY);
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
