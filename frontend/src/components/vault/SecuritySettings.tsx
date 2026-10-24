import { useCallback, useEffect, useState } from 'react';
import { Fingerprint, Loader2, KeyRound, ShieldCheck, Plus, Trash2 } from 'lucide-react';
import { api, type BiometricStatus } from '@/lib/api';
import { registerBiometricDevice } from '@/lib/biometricService';
import { useToast } from './Toast';
import { ConfirmDialog } from './ConfirmDialog';
import type { Vault } from './types';

interface SecuritySettingsProps {
  vault: Vault;
  onVaultChange: (vault: Vault) => void;
}

function formatDate(value: string | null): string {
  if (!value) return 'Never used';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Never used';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function SecuritySettings({ vault, onVaultChange }: SecuritySettingsProps) {
  const [status, setStatus] = useState<BiometricStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [credentialToRemove, setCredentialToRemove] = useState<string | null>(null);
  const { showToast } = useToast();

  const refresh = useCallback(async () => {
    try {
      const { biometric } = await api.getBiometricStatus(vault.id);
      setStatus(biometric);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load biometric status');
    } finally {
      setLoading(false);
    }
  }, [vault.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleEnable = async () => {
    setBusy('enable');
    setError('');
    try {
      const result = await registerBiometricDevice(vault.id);
      if (result.recoveryCodes.length > 0) setFreshCodes(result.recoveryCodes);
      showToast('success', 'Biometric unlock enabled');
      await refresh();
      onVaultChange({
        ...vault,
        security: { biometricRequired: true, hasRecoveryCodes: true },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric setup failed');
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (credentialId: string) => {
    setBusy(credentialId);
    setError('');
    try {
      const result = await api.deleteBiometricCredential(vault.id, credentialId);
      await refresh();
      if (result.remaining === 0) {
        showToast('success', 'Last device removed — biometric unlock disabled');
        onVaultChange({
          ...vault,
          security: { biometricRequired: false, hasRecoveryCodes: false },
        });
      } else {
        showToast('success', 'Device removed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove device');
    } finally {
      setBusy(null);
      setCredentialToRemove(null);
    }
  };

  const handleRegenerate = async () => {
    setBusy('regenerate');
    setError('');
    try {
      const result = await api.regenerateRecoveryCodes(vault.id);
      setFreshCodes(result.recoveryCodes);
      showToast('success', 'New recovery codes generated');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate recovery codes');
    } finally {
      setBusy(null);
      setConfirmRegenerate(false);
    }
  };

  const handleDisable = async () => {
    setBusy('disable');
    setError('');
    try {
      const result = await api.disableBiometric(vault.id);
      setFreshCodes([]);
      await refresh();
      onVaultChange(result.vault);
      showToast('success', 'Biometric unlock disabled');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disable biometric unlock');
    } finally {
      setBusy(null);
      setConfirmDisable(false);
    }
  };

  const required = status?.required ?? vault.security?.biometricRequired ?? false;
  const credentials = status?.credentials ?? [];

  return (
    <div className="pt-4 border-t border-vault-border space-y-4">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-vault-muted uppercase tracking-wider">Security</label>
        {required && (
          <span className="inline-flex items-center gap-1 text-[10px] text-vault-success">
            <ShieldCheck size={12} /> Biometric on
          </span>
        )}
      </div>

      {error && (
        <p className="text-xs text-vault-danger leading-relaxed">{error}</p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-vault-muted">
          <Loader2 size={14} className="animate-spin" /> Loading devices...
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            {credentials.map((credential) => (
              <div
                key={credential.credentialId}
                className="flex items-center gap-3 px-3 py-2.5 border border-vault-border bg-vault-surface"
              >
                <Fingerprint size={15} className="text-vault-accent flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-vault-text truncate">{credential.deviceName}</p>
                  <p className="text-[10px] text-vault-muted">
                    {credential.deviceType === 'multiDevice' ? 'Synced passkey' : 'This device'} · last used{' '}
                    {formatDate(credential.lastUsedAt)}
                  </p>
                </div>
                <button
                  onClick={() => setCredentialToRemove(credential.credentialId)}
                  disabled={busy !== null}
                  title="Remove device"
                  className="text-vault-muted hover:text-vault-danger transition-colors disabled:opacity-40"
                >
                  {busy === credential.credentialId ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                </button>
              </div>
            ))}

            {credentials.length === 0 && (
              <p className="text-[10px] text-vault-muted leading-relaxed">
                No biometric device is registered. Add this device to require a
                fingerprint, face, or screen-lock check after your password.
              </p>
            )}
          </div>

          <button
            onClick={handleEnable}
            disabled={busy !== null}
            className="w-full py-2.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors flex items-center justify-center gap-2 disabled:opacity-40"
          >
            {busy === 'enable' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            {credentials.length === 0 ? 'Enable biometric unlock' : 'Add this device'}
          </button>

          {required && (
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmRegenerate(true)}
                disabled={busy !== null}
                className="flex-1 py-2.5 border border-vault-border text-vault-text text-xs hover:bg-vault-elevated transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <KeyRound size={13} /> New recovery codes
              </button>
              <button
                onClick={() => setConfirmDisable(true)}
                disabled={busy !== null}
                className="flex-1 py-2.5 border border-vault-danger/20 text-vault-danger text-xs hover:bg-vault-danger/5 transition-colors disabled:opacity-40"
              >
                Disable biometrics
              </button>
            </div>
          )}

          {required && (
            <p className="text-[10px] text-vault-muted leading-relaxed">
              {status?.remainingRecoveryCodes ?? 0} recovery code(s) remaining. Each works once if
              biometrics are unavailable.
            </p>
          )}

          {freshCodes.length > 0 && (
            <div className="border border-vault-warning/30 bg-vault-warning/5 p-3 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-vault-warning">
                Recovery codes — save these now
              </p>
              <p className="text-[10px] text-vault-muted">
                They will not be shown again. Store them somewhere safe and offline.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {freshCodes.map((code) => (
                  <code
                    key={code}
                    className="text-[10px] font-mono text-vault-text bg-vault-elevated px-1.5 py-1"
                  >
                    {code}
                  </code>
                ))}
              </div>
              <button
                onClick={() => setFreshCodes([])}
                className="text-[10px] text-vault-muted hover:text-vault-text transition-colors"
              >
                I have saved them
              </button>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={credentialToRemove !== null}
        onOpenChange={(open) => !open && setCredentialToRemove(null)}
        title="Remove this biometric device?"
        description="You will no longer be able to unlock with this device. Other registered devices and recovery codes still work."
        confirmLabel="Remove device"
        onConfirm={() => {
          if (credentialToRemove) void handleRemove(credentialToRemove);
        }}
      />

      <ConfirmDialog
        open={confirmRegenerate}
        onOpenChange={setConfirmRegenerate}
        title="Replace recovery codes?"
        description="All existing recovery codes stop working immediately. The new batch is shown once."
        confirmLabel="Generate new codes"
        onConfirm={() => void handleRegenerate()}
      />

      <ConfirmDialog
        open={confirmDisable}
        onOpenChange={setConfirmDisable}
        title="Disable biometric unlock?"
        description="All registered devices and recovery codes will be removed. The vault will unlock with the password only."
        confirmLabel="Disable"
        onConfirm={() => void handleDisable()}
      />
    </div>
  );
}
