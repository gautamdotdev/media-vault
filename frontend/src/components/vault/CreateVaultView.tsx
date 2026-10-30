import { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Check, X, Fingerprint, Loader2 } from 'lucide-react';
import { PasswordStrengthMeter, getStrength } from './PasswordStrengthMeter';
import { CopyChip } from './CopyChip';
import { useToast } from './Toast';
import { api, type CreateVaultResult } from '@/lib/api';
import { setSession } from '@/lib/session';
import { saveOfflineVerifier } from '@/lib/offlineAuth';
import { useVaultStore } from '@/stores/useVaultStore';
import { deviceHasPlatformAuthenticator, registerBiometricDevice } from '@/lib/biometricService';

interface Props {
  onBack: () => void;
  onOpenVault: (id: string) => void;
  onVaultCreated: (id: string) => void;
}

export function CreateVaultView({ onBack, onOpenVault, onVaultCreated }: Props) {
  const upsertVault = useVaultStore((state) => state.upsertVault);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [createdVault, setCreatedVault] = useState<CreateVaultResult | null>(null);
  const [creating, setCreating] = useState(false);
  const [biometricRequired, setBiometricRequired] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [bioSetupState, setBioSetupState] = useState<'idle' | 'registering' | 'done' | 'failed'>('idle');
  const { showToast } = useToast();

  useEffect(() => {
    void deviceHasPlatformAuthenticator().then(setBiometricSupported);
  }, []);

  const strength = getStrength(password);
  const passwordsMatch = password === confirmPassword && confirmPassword.length > 0;
  const canSubmit = name.trim().length > 0 && strength >= 3 && passwordsMatch;

  const handleCreate = async () => {
    try {
      setCreating(true);
      const result = await api.createVault({ name: name.trim(), password, biometricRequired });
      upsertVault(result.vault);
      setSession(result.vault.id, result.token, result.expiresAt);
      await saveOfflineVerifier(result.vault.id, password);
      setCreatedVault(result);
      onVaultCreated(result.vault.id);
      setCreatedId(result.vault.id);
      showToast('success', 'Vault created');

      if (biometricRequired) {
        setBioSetupState('registering');
        try {
          await registerBiometricDevice(result.vault.id);
          setBioSetupState('done');
          showToast('success', 'Biometric unlock enabled');
        } catch (error) {
          setBioSetupState('failed');
          showToast(
            'error',
            `Biometric setup was not completed: ${
              error instanceof Error ? error.message : 'cancelled'
            }. You can retry from Vault settings.`,
          );
        }
      }
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Failed to create vault');
    } finally {
      setCreating(false);
    }
  };

  if (createdId) {
    return (
      <div className="flex flex-col h-full">
        <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
           <button onClick={onBack} className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated">
            <ArrowLeft size={20} />
          </button>
        </div>
        <div className="flex flex-1 items-center justify-center px-page">
          <div className="mx-auto w-full max-w-md text-center">
             <div className="w-10 h-10 border border-vault-success/40 flex items-center justify-center mx-auto mb-5">
              <Check size={20} className="text-vault-success" />
            </div>
            <p className="text-sm font-medium text-vault-text mb-1">Vault created</p>
            <p className="text-xs text-vault-muted mb-4">Save your Vault ID and password. They cannot be recovered.</p>
            <div className="flex justify-center mb-6">
              <CopyChip text={createdId} />
            </div>
            {biometricRequired && (
              <div className="mb-4 text-xs">
                {bioSetupState === 'registering' && (
                  <span className="inline-flex items-center gap-2 text-vault-muted">
                    <Loader2 size={13} className="animate-spin" /> Waiting for biometric setup...
                  </span>
                )}
                {bioSetupState === 'done' && (
                  <span className="inline-flex items-center gap-2 text-vault-success">
                    <Fingerprint size={13} /> Biometric unlock enabled
                  </span>
                )}
                {bioSetupState === 'failed' && (
                  <span className="text-vault-warning">
                    Biometric setup not completed — retry from Vault settings.
                  </span>
                )}
              </div>
            )}
            {createdVault?.recoveryCodes?.length ? (
              <div className="mb-6 border border-vault-warning/30 bg-vault-warning/5 p-3 text-left">
                <p className="text-[10px] font-bold uppercase tracking-wider text-vault-warning mb-2">
                  Recovery codes — save these now
                </p>
                <p className="text-[10px] text-vault-muted mb-2">
                  Each code can be used once if biometric unlock is unavailable. They will not be shown again.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {createdVault.recoveryCodes.map((code) => (
                    <code key={code} className="text-[10px] font-mono text-vault-text bg-vault-elevated px-2 py-1">
                      {code}
                    </code>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              <button onClick={() => onOpenVault(createdId)} className="min-h-11 w-full bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium hover:opacity-90 transition-opacity">
                Open vault
              </button>
              <button onClick={onBack} className="min-h-11 w-full border border-vault-border px-4 py-2 text-vault-text text-sm hover:bg-vault-elevated transition-colors">
                Back
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
        <button onClick={onBack} className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated">
          <ArrowLeft size={20} />
        </button>
        <span className="text-sm font-medium text-vault-text">New vault</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-page pb-8 pt-6">
        <div className="mx-auto w-full max-w-md space-y-6">
          <div>
            <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Name</label>
            <div className="relative">
              <input
                value={name}
                onChange={e => setName(e.target.value.slice(0, 40))}
                placeholder="e.g. Family Trip 2025"
                className="min-h-11 w-full px-3 py-2 bg-vault-surface border border-vault-border text-vault-text text-sm placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none transition-colors"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-vault-muted">{name.length}/40</span>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Password</label>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Strong password"
                className="min-h-11 w-full px-3 py-2 pr-10 bg-vault-surface border border-vault-border text-vault-text text-sm placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none transition-colors"
              />
              <button onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Hide password' : 'Show password'} className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-vault-muted transition-colors hover:text-vault-text">
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {password.length > 0 && (
              <div className="mt-2">
                <PasswordStrengthMeter password={password} />
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Confirm password</label>
            <div className="relative">
              <input
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="min-h-11 w-full px-3 py-2 pr-12 bg-vault-surface border border-vault-border text-vault-text text-sm placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none transition-colors"
              />
              <div className="absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-2">
                {confirmPassword.length > 0 && (
                  passwordsMatch
                    ? <Check size={14} className="text-vault-success" />
                    : <X size={14} className="text-vault-danger" />
                )}
                <button onClick={() => setShowConfirm(!showConfirm)} aria-label={showConfirm ? 'Hide password' : 'Show password'} className="flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:text-vault-text">
                  {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          {biometricSupported && (
            <div className="p-3 border border-vault-border bg-vault-surface flex items-start gap-3">
              <Fingerprint size={18} className="text-vault-accent mt-0.5 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-vault-text">Require biometric unlock</p>
                <p className="text-[10px] text-vault-muted mt-1 leading-relaxed">
                  Adds a second step after the password using this device's fingerprint,
                  face, or screen lock. Recovery codes are generated as a backup.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={biometricRequired}
                onClick={() => setBiometricRequired((value) => !value)}
                className={`relative h-5 w-10 flex-shrink-0 transition-colors after:absolute after:-inset-3 after:content-[""] ${biometricRequired ? 'bg-vault-accent' : 'bg-vault-border'}`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 bg-vault-bg transition-transform ${biometricRequired ? 'translate-x-5' : 'translate-x-0.5'}`}
                />
              </button>
            </div>
          )}

          <button
            onClick={handleCreate}
            disabled={!canSubmit || creating}
            className="min-h-11 w-full bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium disabled:opacity-20 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
          >
            {creating ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" />
                {bioSetupState === 'registering' ? 'Setting up biometrics...' : 'Creating...'}
              </span>
            ) : 'Create vault'}
          </button>
        </div>
      </div>
    </div>
  );
}
