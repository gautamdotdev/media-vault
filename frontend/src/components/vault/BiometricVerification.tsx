import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Fingerprint, AlertCircle, Loader, Eye, EyeOff } from "lucide-react";
import { verifyBiometric, isBiometricRegistered } from "@/lib/biometricService";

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
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    if (open) {
      setPin("");
      setError(null);
      setAttempts(0);
    }
  }, [open]);

  const handleVerify = async () => {
    setError(null);

    if (!pin) {
      setError("Please enter your PIN");
      return;
    }

    setIsVerifying(true);

    try {
      const registered = isBiometricRegistered();
      if (!registered) {
        throw new Error("Biometric is not registered. Please register first.");
      }

      await verifyBiometric(pin);
      setError(null);
      setPin("");
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Biometric verification failed";
      setError(errorMessage);
      onError(errorMessage);

      const newAttempts = attempts + 1;
      setAttempts(newAttempts);

      if (newAttempts >= 3) {
        setError("Too many failed attempts. Please try again later.");
        setTimeout(() => {
          onOpenChange(false);
        }, 2000);
      }

      setPin("");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !isVerifying && pin) {
      handleVerify();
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
                  ? "Verifying PIN"
                  : error
                    ? "Verification Failed"
                    : "Enter Your Security PIN"}
              </h2>

              <p className="text-xs text-vault-muted mb-4">
                {isVerifying
                  ? "Please wait..."
                  : error
                    ? error
                    : "Enter your 4+ digit PIN to access this vault"}
              </p>
            </div>

            {!error || attempts < 3 ? (
              <div className="space-y-3">
                <div className="relative">
                  <div className="flex gap-2">
                    <input
                      type={showPin ? "text" : "password"}
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder="Enter PIN"
                      maxLength={12}
                      inputMode="numeric"
                      disabled={isVerifying}
                      autoFocus
                      className="flex-1 px-3 py-2 text-sm bg-vault-elevated border border-vault-border text-vault-text placeholder:text-vault-muted focus:border-vault-accent focus:outline-none transition-colors"
                    />
                    <button
                      onClick={() => setShowPin(!showPin)}
                      disabled={isVerifying}
                      className="px-3 py-2 text-vault-muted hover:bg-vault-elevated border border-vault-border transition-colors disabled:opacity-50"
                      type="button"
                    >
                      {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                {attempts > 0 && attempts < 3 && (
                  <p className="text-xs text-yellow-400">
                    {3 - attempts} attempts remaining
                  </p>
                )}
              </div>
            ) : null}

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => onOpenChange(false)}
                disabled={isVerifying}
                className="flex-1 px-4 py-2 text-sm text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-vault-border"
              >
                Cancel
              </button>
              {(!error || attempts < 3) && (
                <button
                  onClick={handleVerify}
                  disabled={isVerifying || !pin}
                  className="flex-1 px-4 py-2 text-sm bg-vault-accent text-vault-bg font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isVerifying ? (
                    <>
                      <Loader size={14} className="animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    "Verify"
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
