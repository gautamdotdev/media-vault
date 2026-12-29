import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Unlock, Eye, EyeOff, Loader2, Plus, Fingerprint, KeyRound, ShieldCheck, Mail } from 'lucide-react';
import { authenticateWithBiometrics, recoverVault } from '@/lib/biometricService';
import { api } from '@/lib/api';
import { useToast } from './Toast';
import type { Vault, VaultMap, ViewState } from './types';

export type UnlockResult = { pendingToken: string; vaultId: string } | void;

interface Props {
  onBack: () => void;
  onUnlock: (
    id: string,
    password?: string,
    session?: { token: string; expiresAt: string; vault?: Vault },
  ) => Promise<UnlockResult> | UnlockResult;
  onNavigate: (view: ViewState) => void;
  vaults: VaultMap;
  isLoading?: boolean;
}

export function AccessVaultView({ onBack, onUnlock, onNavigate, vaults, isLoading = false }: Props) {
  const [vaultId, setVaultId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [challenge, setChallenge] = useState<{ pendingToken: string; vaultId: string } | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [emailRecoveryOpen, setEmailRecoveryOpen] = useState(false);
  const [emailRecoveryStep, setEmailRecoveryStep] = useState<'request' | 'verify'>('request');
  const [emailRecoveryVaultId, setEmailRecoveryVaultId] = useState('');
  const [emailRecoveryCode, setEmailRecoveryCode] = useState('');
  const [emailRecoveryPassword, setEmailRecoveryPassword] = useState('');
  const [emailRecoveryConfirm, setEmailRecoveryConfirm] = useState('');
  const [emailRecoveryBusy, setEmailRecoveryBusy] = useState(false);
  const [emailRecoveryError, setEmailRecoveryError] = useState('');
  const [emailRecoveryMessage, setEmailRecoveryMessage] = useState('');
  const [showEmailRecoveryPw, setShowEmailRecoveryPw] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown(c => c - 1), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const finishUnlock = async (session: { token: string; expiresAt: string; vault?: Vault }, id: string) => {
    await onUnlock(id, undefined, session);
  };

  const runBiometric = async (pendingToken: string, id: string) => {
    setBioBusy(true);
    setBioError('');
    try {
      const session = await authenticateWithBiometrics(id, pendingToken);
      await finishUnlock(session, id);
    } catch (err) {
      setBioError(
        err instanceof Error
          ? err.message
          : 'Biometric verification failed. Try again or use a recovery code.',
      );
    } finally {
      setBioBusy(false);
    }
  };

  const handleUnlock = () => {
    if (cooldown > 0 || loading) return;
    setLoading(true);
    setError('');
    setTimeout(async () => {
      try {
        const result = await onUnlock(vaultId, password);
        if (result?.pendingToken) {
          setChallenge({ pendingToken: result.pendingToken, vaultId: result.vaultId });
          setLoading(false);
          void runBiometric(result.pendingToken, result.vaultId);
          return;
        }
        showToast('success', 'Vault unlocked');
      } catch (err) {
        const newAttempts = attempts + 1;
        setAttempts(newAttempts);
        setError(err instanceof Error ? err.message : 'Incorrect Vault ID or password.');
        setShake(true);
        setTimeout(() => setShake(false), 500);
        if (newAttempts >= 3) {
          setCooldown(30);
          setAttempts(0);
        }
      } finally {
        setLoading(false);
      }
    }, 600);
  };

  const handleRecovery = async () => {
    if (!challenge || !recoveryCode.trim() || recoveryBusy) return;
    setRecoveryBusy(true);
    setBioError('');
    try {
      const session = await recoverVault(
        challenge.vaultId,
        challenge.pendingToken,
        recoveryCode.trim(),
      );
      showToast('success', 'Recovery code accepted');
      await finishUnlock(session, challenge.vaultId);
    } catch (err) {
      setBioError(err instanceof Error ? err.message : 'Recovery code was rejected');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const cancelChallenge = () => {
    setChallenge(null);
    setBioError('');
    setShowRecovery(false);
    setRecoveryCode('');
  };

  const openEmailRecovery = () => {
    setEmailRecoveryVaultId(vaultId.trim().toUpperCase());
    setEmailRecoveryStep('request');
    setEmailRecoveryCode('');
    setEmailRecoveryPassword('');
    setEmailRecoveryConfirm('');
    setEmailRecoveryError('');
    setEmailRecoveryMessage('');
    setEmailRecoveryOpen(true);
  };

  const closeEmailRecovery = () => {
    setEmailRecoveryOpen(false);
    setEmailRecoveryError('');
    setEmailRecoveryMessage('');
    setEmailRecoveryBusy(false);
  };

  const handleRequestEmailRecovery = async () => {
    const id = emailRecoveryVaultId.trim().toUpperCase();
    if (!id || emailRecoveryBusy) return;
    setEmailRecoveryBusy(true);
    setEmailRecoveryError('');
    setEmailRecoveryMessage('');
    try {
      const result = await api.requestEmailRecovery(id);
      setEmailRecoveryMessage(result.message);
      setEmailRecoveryStep('verify');
    } catch (err) {
      setEmailRecoveryError(
        err instanceof Error ? err.message : 'Could not send a recovery code. Try again.',
      );
    } finally {
      setEmailRecoveryBusy(false);
    }
  };

  const handleVerifyEmailRecovery = async () => {
    const id = emailRecoveryVaultId.trim().toUpperCase();
    const code = emailRecoveryCode.trim();
    if (!id || !code || !emailRecoveryPassword || emailRecoveryBusy) return;
    if (emailRecoveryPassword.length < 8) {
      setEmailRecoveryError('Your new password must be at least 8 characters.');
      return;
    }
    if (emailRecoveryPassword !== emailRecoveryConfirm) {
      setEmailRecoveryError('The passwords do not match.');
      return;
    }
    setEmailRecoveryBusy(true);
    setEmailRecoveryError('');
    try {
      const result = await api.verifyEmailRecovery(id, code, emailRecoveryPassword);
      showToast('success', 'Password reset — vault unlocked');
      await onUnlock(id, emailRecoveryPassword, {
        token: result.token,
        expiresAt: result.expiresAt,
        vault: result.vault,
      });
    } catch (err) {
      setEmailRecoveryError(
        err instanceof Error ? err.message : 'Invalid or expired recovery code.',
      );
    } finally {
      setEmailRecoveryBusy(false);
    }
  };

  const recentVaults = Object.entries(vaults).slice(0, 3);

  if (isLoading) {
    return (
      <div className="flex flex-col h-full">
        <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
          <div className="w-9 h-9 animate-pulse bg-vault-elevated rounded-lg" />
          <div className="flex-1 h-5 animate-pulse bg-vault-elevated rounded w-24" />
          <div className="w-20 h-6 animate-pulse bg-vault-elevated rounded flex items-center justify-center gap-1">
            <div className="w-4 h-4 rounded" />
            <div className="w-8 h-4 rounded" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-page pb-8 pt-8">
          <div className="mx-auto w-full max-w-md space-y-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="h-3 w-1/3 animate-pulse bg-vault-elevated rounded" />
                <div className="h-10 w-full animate-pulse bg-vault-elevated rounded" />
              </div>
              <div className="space-y-2">
                <div className="h-3 w-1/3 animate-pulse bg-vault-elevated rounded" />
                <div className="h-10 w-full animate-pulse bg-vault-elevated rounded" />
              </div>
              <div className="h-12 w-full animate-pulse bg-vault-elevated rounded" />
            </div>
            <div className="pt-6 border-t border-vault-border">
              <div className="h-3 w-1/4 animate-pulse bg-vault-elevated rounded mb-3" />
              <div className="space-y-1">
                <div className="h-10 w-full animate-pulse bg-vault-elevated rounded" />
                <div className="h-10 w-full animate-pulse bg-vault-elevated rounded" />
                <div className="h-10 w-full animate-pulse bg-vault-elevated rounded" />
              </div>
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
        <span className="text-sm font-medium text-vault-text flex-1">Access vault</span>
        <button
          onClick={() => onNavigate('create')}
          className="flex min-h-11 items-center gap-2 px-2 text-xs text-vault-muted transition-colors hover:text-vault-text"
        >
          <Plus size={16} /> New
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-page pb-8 pt-8">
        <div className="mx-auto w-full max-w-md space-y-6">
          {error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-3 border border-vault-danger/30 bg-vault-danger/5 text-sm text-vault-danger"
            >
              {error}
            </motion.div>
          )}

          {cooldown > 0 && (
            <div className="p-3 border border-vault-warning/30 bg-vault-warning/5 text-sm text-vault-warning">
              Too many attempts. Wait {cooldown}s.
            </div>
          )}

          {challenge ? (
            <div className="space-y-4">
              <div className="p-4 border border-vault-accent/30 bg-vault-accent/5 space-y-3">
                <div className="flex items-center gap-2 text-vault-text">
                  <ShieldCheck size={18} className="text-vault-accent" />
                  <span className="text-sm font-medium">Biometric verification required</span>
                </div>
                <p className="text-xs text-vault-muted leading-relaxed">
                  Your password was correct. Confirm it is you with this device's fingerprint,
                  face, or screen lock to finish unlocking.
                </p>

                {bioError && (
                  <p className="text-xs text-vault-danger leading-relaxed">{bioError}</p>
                )}

                <button
                  onClick={() => void runBiometric(challenge.pendingToken, challenge.vaultId)}
                  disabled={bioBusy}
                  className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium disabled:opacity-40 hover:opacity-90 transition-opacity"
                >
                  {bioBusy ? <Loader2 size={16} className="animate-spin" /> : <Fingerprint size={16} />}
                  {bioBusy ? 'Waiting for biometrics...' : 'Verify with biometrics'}
                </button>
              </div>

              {!showRecovery ? (
                <button
                  onClick={() => setShowRecovery(true)}
                  className="w-full text-xs text-vault-muted hover:text-vault-text transition-colors flex items-center justify-center gap-1"
                >
                  <KeyRound size={13} /> Use a recovery code instead
                </button>
              ) : (
                <div className="p-4 border border-vault-border bg-vault-surface space-y-3">
                  <label className="text-xs font-medium text-vault-muted block uppercase tracking-wider">
                    Recovery code
                  </label>
                  <input
                    value={recoveryCode}
                    onChange={e => setRecoveryCode(e.target.value.toUpperCase())}
                    placeholder="MV-XXXXXX-XXXXXX"
                    className="min-h-11 w-full px-3 py-2 bg-vault-bg border border-vault-border text-vault-text font-mono text-sm placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none"
                  />
                  <p className="text-[10px] text-vault-muted">Each recovery code works once.</p>
                  <button
                    onClick={() => void handleRecovery()}
                    disabled={!recoveryCode.trim() || recoveryBusy}
                    className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium disabled:opacity-30 hover:opacity-90 transition-opacity"
                  >
                    {recoveryBusy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                    {recoveryBusy ? 'Checking...' : 'Unlock with recovery code'}
                  </button>
                </div>
              )}

              <button
                onClick={cancelChallenge}
                className="min-h-11 w-full border border-vault-border px-4 py-2 text-vault-text text-sm hover:bg-vault-elevated transition-colors"
              >
                Back to password
              </button>
            </div>
          ) : emailRecoveryOpen ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-vault-text">
                <Mail size={18} className="text-vault-accent" />
                <span className="text-sm font-medium">Recover vault by email</span>
              </div>

              {emailRecoveryError && (
                <div className="p-3 border border-vault-danger/30 bg-vault-danger/5 text-sm text-vault-danger">
                  {emailRecoveryError}
                </div>
              )}
              {emailRecoveryMessage && (
                <div className="p-3 border border-vault-accent/30 bg-vault-accent/5 text-xs leading-relaxed text-vault-text">
                  {emailRecoveryMessage}
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Vault ID</label>
                <input
                  value={emailRecoveryVaultId}
                  onChange={e => setEmailRecoveryVaultId(e.target.value.toUpperCase())}
                  placeholder="VAULT-XXXX-XXXX"
                  disabled={emailRecoveryStep === 'verify'}
                  className="min-h-11 w-full px-3 py-2 bg-vault-surface border border-vault-border text-vault-text font-mono text-sm placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none transition-colors disabled:opacity-60"
                />
              </div>

              {emailRecoveryStep === 'request' ? (
                <>
                  <p className="text-xs text-vault-muted leading-relaxed">
                    If this vault has a recovery email configured, we will send a 6-digit recovery
                    code to it. The code expires after a short time.
                  </p>
                  <button
                    onClick={() => void handleRequestEmailRecovery()}
                    disabled={emailRecoveryBusy || !emailRecoveryVaultId.trim()}
                    className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
                  >
                    {emailRecoveryBusy ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
                    {emailRecoveryBusy ? 'Sending...' : 'Send recovery code'}
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Recovery code</label>
                    <input
                      value={emailRecoveryCode}
                      onChange={e => setEmailRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      className="min-h-11 w-full px-3 py-2 bg-vault-surface border border-vault-border text-vault-text font-mono text-sm tracking-[0.3em] placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">New password</label>
                    <div className="relative">
                      <input
                        type={showEmailRecoveryPw ? 'text' : 'password'}
                        value={emailRecoveryPassword}
                        onChange={e => setEmailRecoveryPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        autoComplete="new-password"
                        className="min-h-11 w-full border border-vault-border bg-vault-surface py-2 pl-3 pr-12 text-vault-text text-sm placeholder:text-vault-muted/40 transition-colors focus:border-vault-muted focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEmailRecoveryPw(!showEmailRecoveryPw)}
                        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                      >
                        {showEmailRecoveryPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Confirm new password</label>
                    <input
                      type={showEmailRecoveryPw ? 'text' : 'password'}
                      value={emailRecoveryConfirm}
                      onChange={e => setEmailRecoveryConfirm(e.target.value)}
                      placeholder="Repeat new password"
                      autoComplete="new-password"
                      onKeyDown={e => e.key === 'Enter' && void handleVerifyEmailRecovery()}
                      className="min-h-11 w-full border border-vault-border bg-vault-surface py-2 pl-3 pr-3 text-vault-text text-sm placeholder:text-vault-muted/40 transition-colors focus:border-vault-muted focus:outline-none"
                    />
                  </div>
                  <button
                    onClick={() => void handleVerifyEmailRecovery()}
                    disabled={
                      emailRecoveryBusy ||
                      !emailRecoveryCode.trim() ||
                      !emailRecoveryPassword ||
                      !emailRecoveryConfirm
                    }
                    className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
                  >
                    {emailRecoveryBusy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                    {emailRecoveryBusy ? 'Resetting...' : 'Reset password & unlock'}
                  </button>
                  <button
                    onClick={() => {
                      setEmailRecoveryStep('request');
                      setEmailRecoveryError('');
                      setEmailRecoveryMessage('');
                      setEmailRecoveryCode('');
                    }}
                    className="min-h-11 w-full text-xs text-vault-muted hover:text-vault-text transition-colors"
                  >
                    Send a new code
                  </button>
                </>
              )}

              <button
                onClick={closeEmailRecovery}
                className="min-h-11 w-full border border-vault-border px-4 py-2 text-vault-text text-sm hover:bg-vault-elevated transition-colors"
              >
                Back to password
              </button>
            </div>
          ) : (
          <motion.div
            animate={shake ? { x: [0, -8, 8, -8, 8, 0] } : {}}
            transition={{ duration: 0.4 }}
            className="space-y-4"
          >
            <div>
              <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Vault ID</label>
              <input
                value={vaultId}
                onChange={e => setVaultId(e.target.value.toUpperCase())}
                placeholder="VAULT-XXXX-XXXX"
                className="min-h-11 w-full px-3 py-2 bg-vault-surface border border-vault-border text-vault-text font-mono text-sm placeholder:text-vault-muted/40 focus:border-vault-muted focus:outline-none transition-colors"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-vault-muted mb-2 block uppercase tracking-wider">Password</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter vault password"
                  className="min-h-11 w-full border border-vault-border bg-vault-surface py-2 pl-3 pr-12 text-vault-text text-sm placeholder:text-vault-muted/40 transition-colors focus:border-vault-muted focus:outline-none"
                  onKeyDown={e => e.key === 'Enter' && vaultId && password && handleUnlock()}
                />
                <button onClick={() => setShowPw(!showPw)} className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-vault-muted transition-colors hover:text-vault-text">
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              onClick={handleUnlock}
              disabled={loading || cooldown > 0 || !vaultId || !password}
              className="flex min-h-11 w-full items-center justify-center gap-2 bg-vault-accent px-4 py-2 text-vault-bg text-sm font-medium disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Unlock size={16} />}
              {loading ? 'Unlocking...' : 'Unlock'}
            </button>
            <button
              type="button"
              onClick={openEmailRecovery}
              className="min-h-11 w-full text-xs text-vault-muted hover:text-vault-text transition-colors flex items-center justify-center gap-1.5"
            >
              <Mail size={13} /> Forgot password? Recover by email
            </button>
          </motion.div>
          )}

          {!challenge && !emailRecoveryOpen && recentVaults.length > 0 && (
            <div className="pt-6 border-t border-vault-border">
              <p className="mb-3 text-xs uppercase tracking-wider text-vault-muted">Recent</p>
              <div className="space-y-1">
                {recentVaults.map(([id, v]) => (
                  <button
                    key={id}
                    onClick={() => setVaultId(id)}
                    className="flex min-h-11 w-full items-center justify-between border border-vault-border px-3 py-2 hover:bg-vault-elevated transition-colors text-left"
                  >
                    <span className="text-sm text-vault-text">{v.name}</span>
                    <span className="text-xs font-mono text-vault-muted">{id.slice(0, 9)}…</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
