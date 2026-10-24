import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { api, type BiometricSessionResult } from './api';

export function browserSupportsBiometrics(): boolean {
  try {
    return browserSupportsWebAuthn();
  } catch {
    return false;
  }
}

/** True when this device exposes a built-in authenticator (Face ID, Touch ID, Windows Hello...). */
export async function deviceHasPlatformAuthenticator(): Promise<boolean> {
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

/** Register a platform authenticator for an already-authenticated vault. */
export async function registerBiometricDevice(
  vaultId: string,
  deviceName?: string,
): Promise<{ verified: boolean; recoveryCodes: string[] }> {
  if (!browserSupportsBiometrics()) {
    throw new Error('This browser does not support biometric unlock');
  }

  const { options, recoveryCodes = [] } = await api.beginBiometricRegistration(vaultId);
  const response = await startRegistration({ optionsJSON: options });

  await api.finishBiometricRegistration(
    vaultId,
    response,
    deviceName || defaultDeviceName(),
  );

  return { verified: true, recoveryCodes };
}

/**
 * Complete the second unlock step. `pendingToken` comes from the password
 * response; this call proves possession of the registered authenticator and
 * receives a full session.
 */
export async function authenticateWithBiometrics(
  vaultId: string,
  pendingToken: string,
): Promise<BiometricSessionResult> {
  if (!browserSupportsBiometrics()) {
    throw new Error('This browser does not support biometric unlock');
  }

  const { options } = await api.beginBiometricAuthentication(vaultId, pendingToken);
  const response = await startAuthentication({ optionsJSON: options });
  return api.finishBiometricAuthentication(vaultId, pendingToken, response);
}

export async function recoverVault(
  vaultId: string,
  pendingToken: string,
  recoveryCode: string,
): Promise<BiometricSessionResult & { remainingRecoveryCodes: number }> {
  return api.recoverVaultWithCode(vaultId, pendingToken, recoveryCode);
}

function defaultDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Apple device';
  if (/Android/i.test(ua)) return 'Android device';
  if (/Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Linux/i.test(ua)) return 'Linux device';
  return 'This device';
}
