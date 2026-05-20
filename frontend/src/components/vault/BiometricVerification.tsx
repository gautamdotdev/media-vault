import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Fingerprint, AlertCircle, Loader } from "lucide-react";
import {
  verifyBiometric,
  isBiometricAvailable,
  isBiometricRegistered,
} from "@/lib/biometricService";

interface BiometricVerificationProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  onError: (error: string) => void;
}

export function BiometricVerification({
  open,
  onOpenChange,
  onSuccess,
  onError,
}: BiometricVerificationProps) {
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioRegistered, setBioRegistered] = useState(false);

  useEffect(() => {
    if (open) {
      checkBiometricStatus();
      attemptVerification();
    }
  }, [open]);

  const checkBiometricStatus = async () => {
    const available = await isBiometricAvailable();
    const registered = isBiometricRegistered();
    setBioAvailable(available);
    setBioRegistered(registered);
  };

  const attemptVerification = async () => {
    setIsVerifying(true);
    setError(null);

    try {
      const available = await isBiometricAvailable();
      if (!available) {
        setError("Biometric authentication is not available on this device");
        onError("Biometric authentication is not available on this device");
        return;
      }

      const registered = isBiometricRegistered();
      if (!registered) {
        setError(
          "Biometric is not registered. Please register your fingerprint first.",
        );
        onError("Biometric is not registered");
        return;
      }

      const verified = await verifyBiometric();
      if (verified) {
        setError(null);
        onSuccess();
        onOpenChange(false);
      } else {
        setError("Fingerprint verification failed. Please try again.");
        onError("Verification failed");
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Biometric verification failed";
      setError(errorMessage);
      onError(errorMessage);
    } finally {
      setIsVerifying(false);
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
            onClick={() => !isVerifying && onOpenChange(false)}
          />
          {/* Modal */}
          <motion.div
            key="modal"
            initial={{ opacity: 0, scale: 0.92, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 bg-vault-surface border border-vault-border shadow-2xl p-6 space-y-4"
          >
            <div className="flex flex-col items-center text-center">
              <div className="mb-4 p-3 bg-vault-elevated border border-vault-border rounded-lg">
                {isVerifying ? (
                  <Loader
                    size={32}
                    className="text-vault-accent animate-spin"
                  />
                ) : error ? (
                  <AlertCircle size={32} className="text-red-500" />
                ) : (
                  <Fingerprint size={32} className="text-vault-accent" />
                )}
              </div>

              <h2 className="text-base font-semibold text-vault-text mb-1">
                {isVerifying
                  ? "Verifying Fingerprint"
                  : error
                    ? "Verification Failed"
                    : "Verify Your Fingerprint"}
              </h2>

              <p className="text-xs text-vault-muted mb-4">
                {isVerifying
                  ? "Please place your finger on the scanner"
                  : error
                    ? error
                    : "Touch the fingerprint sensor to access this vault"}
              </p>

              {!bioAvailable && (
                <div className="w-full mb-3 p-3 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400">
                  Biometric authentication is not available on this device
                </div>
              )}

              {bioAvailable && !bioRegistered && (
                <div className="w-full mb-3 p-3 bg-yellow-500/10 border border-yellow-500/30 rounded text-xs text-yellow-400">
                  Biometric not registered. Contact support to register.
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => onOpenChange(false)}
                disabled={isVerifying}
                className="flex-1 px-4 py-2 text-sm text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-vault-border"
              >
                Cancel
              </button>
              {error && (
                <button
                  onClick={attemptVerification}
                  disabled={isVerifying || !bioAvailable || !bioRegistered}
                  className="flex-1 px-4 py-2 text-sm bg-vault-accent text-vault-bg font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Try Again
                </button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
