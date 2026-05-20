import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Fingerprint, CheckCircle, AlertCircle, Loader } from "lucide-react";
import {
  registerBiometric,
  isBiometricAvailable,
  isBiometricRegistered,
  clearBiometricRegistration,
} from "@/lib/biometricService";

interface BiometricSetupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function BiometricSetup({
  open,
  onOpenChange,
  onSuccess,
}: BiometricSetupProps) {
  const [isRegistering, setIsRegistering] = useState(false);
  const [isRegistered, setIsRegistered] = useState(isBiometricRegistered());
  const [error, setError] = useState<string | null>(null);
  const [bioAvailable, setBioAvailable] = useState(false);

  useEffect(() => {
    if (open) {
      checkStatus();
    }
  }, [open]);

  const checkStatus = async () => {
    const available = await isBiometricAvailable();
    setBioAvailable(available);
    setIsRegistered(isBiometricRegistered());
    setError(null);
  };

  const handleRegister = async () => {
    setIsRegistering(true);
    setError(null);

    try {
      const available = await isBiometricAvailable();
      if (!available) {
        throw new Error(
          "Biometric authentication is not available on this device",
        );
      }

      await registerBiometric();
      setIsRegistered(true);
      setError(null);
      onSuccess?.();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to register biometric";
      setError(errorMessage);
      setIsRegistered(false);
    } finally {
      setIsRegistering(false);
    }
  };

  const handleClear = async () => {
    try {
      setIsRegistering(true);
      await clearBiometricRegistration();
      setIsRegistered(false);
      setError(null);
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to clear biometric";
      setError(errorMessage);
    } finally {
      setIsRegistering(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            onClick={() => !isRegistering && onOpenChange(false)}
          />
          {/* Modal */}
          <motion.div
            key="modal"
            initial={{ opacity: 0, scale: 0.92, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 bg-vault-surface border border-vault-border shadow-2xl p-6 space-y-4"
            onAnimationComplete={() => {
              if (open) checkStatus();
            }}
          >
            <div className="flex flex-col items-center text-center">
              <div className="mb-4 p-3 bg-vault-elevated border border-vault-border rounded-lg">
                {isRegistering ? (
                  <Loader
                    size={32}
                    className="text-vault-accent animate-spin"
                  />
                ) : isRegistered ? (
                  <CheckCircle size={32} className="text-green-500" />
                ) : error ? (
                  <AlertCircle size={32} className="text-red-500" />
                ) : (
                  <Fingerprint size={32} className="text-vault-accent" />
                )}
              </div>

              <h2 className="text-base font-semibold text-vault-text mb-1">
                {isRegistering
                  ? "Setting Up Biometric"
                  : isRegistered
                    ? "Biometric Enabled"
                    : "Set Up Biometric"}
              </h2>

              <p className="text-xs text-vault-muted mb-4">
                {isRegistering
                  ? "Please follow the biometric prompt on your device"
                  : isRegistered
                    ? "Your device biometric is now protecting your vaults"
                    : error
                      ? error
                      : "Use your device's fingerprint, Face ID, or Windows Hello to access your vaults"}
              </p>

              {!bioAvailable && (
                <div className="w-full mb-3 p-3 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400">
                  Biometric is not available on this device
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => onOpenChange(false)}
                disabled={isRegistering}
                className="flex-1 px-4 py-2 text-sm text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-vault-border"
              >
                Close
              </button>
              {isRegistered && (
                <button
                  onClick={handleClear}
                  disabled={isRegistering}
                  className="flex-1 px-4 py-2 text-sm bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-red-500/30"
                >
                  Remove
                </button>
              )}
              {!isRegistered && (
                <button
                  onClick={handleRegister}
                  disabled={isRegistering || !bioAvailable}
                  className="flex-1 px-4 py-2 text-sm bg-vault-accent text-vault-bg font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isRegistering ? (
                    <>
                      <Loader size={14} className="animate-spin" />
                      Setting Up...
                    </>
                  ) : (
                    "Set Up"
                  )}
                </button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
