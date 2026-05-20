import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Fingerprint,
  CheckCircle,
  AlertCircle,
  Loader,
  Eye,
  EyeOff,
} from "lucide-react";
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
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [step, setStep] = useState<"view" | "register">("view");

  const checkStatus = async () => {
    const available = await isBiometricAvailable();
    setBioAvailable(available);
    setIsRegistered(isBiometricRegistered());
  };

  const handleRegister = async () => {
    setError(null);

    // Validate PIN
    if (!pin || pin.length < 4) {
      setError("PIN must be at least 4 digits");
      return;
    }

    if (pin !== confirmPin) {
      setError("PINs do not match");
      return;
    }

    if (!/^\d+$/.test(pin)) {
      setError("PIN must contain only digits (0-9)");
      return;
    }

    setIsRegistering(true);

    try {
      const available = await isBiometricAvailable();
      if (!available) {
        throw new Error(
          "Biometric authentication is not available on this device",
        );
      }

      await registerBiometric(pin);
      setIsRegistered(true);
      setError(null);
      setPin("");
      setConfirmPin("");
      setStep("view");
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

  const handleClear = () => {
    clearBiometricRegistration();
    setIsRegistered(false);
    setError(null);
    setPin("");
    setConfirmPin("");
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
            {step === "view" ? (
              <>
                <div className="flex flex-col items-center text-center">
                  <div className="mb-4 p-3 bg-vault-elevated border border-vault-border rounded-lg">
                    {isRegistered ? (
                      <CheckCircle size={32} className="text-green-500" />
                    ) : error ? (
                      <AlertCircle size={32} className="text-red-500" />
                    ) : (
                      <Fingerprint size={32} className="text-vault-accent" />
                    )}
                  </div>

                  <h2 className="text-base font-semibold text-vault-text mb-1">
                    {isRegistered
                      ? "Biometric Protection Enabled"
                      : "Set Up Biometric Protection"}
                  </h2>

                  <p className="text-xs text-vault-muted mb-4">
                    {isRegistered
                      ? "Your vaults are protected with a security PIN"
                      : "Create a 4+ digit PIN to protect your vaults. You'll verify this PIN before opening each vault."}
                  </p>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => onOpenChange(false)}
                    disabled={isRegistering}
                    className="flex-1 px-4 py-2 text-sm text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-vault-border"
                  >
                    Close
                  </button>
                  {isRegistered ? (
                    <button
                      onClick={handleClear}
                      disabled={isRegistering}
                      className="flex-1 px-4 py-2 text-sm bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-red-500/30"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setStep("register");
                        setError(null);
                      }}
                      disabled={isRegistering || !bioAvailable}
                      className="flex-1 px-4 py-2 text-sm bg-vault-accent text-vault-bg font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Create PIN
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-vault-text mb-4">
                      Create Your Security PIN
                    </h2>

                    <div className="space-y-3">
                      <div className="relative">
                        <label className="text-xs text-vault-muted mb-1 block">
                          PIN (4+ digits)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type={showPin ? "text" : "password"}
                            value={pin}
                            onChange={(e) => setPin(e.target.value)}
                            placeholder="Enter PIN"
                            className="flex-1 px-3 py-2 text-sm bg-vault-elevated border border-vault-border text-vault-text placeholder:text-vault-muted focus:border-vault-accent focus:outline-none transition-colors"
                            disabled={isRegistering}
                          />
                          <button
                            onClick={() => setShowPin(!showPin)}
                            className="px-3 py-2 text-vault-muted hover:bg-vault-elevated border border-vault-border transition-colors"
                            type="button"
                          >
                            {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <div className="relative">
                        <label className="text-xs text-vault-muted mb-1 block">
                          Confirm PIN
                        </label>
                        <div className="flex gap-2">
                          <input
                            type={showPin ? "text" : "password"}
                            value={confirmPin}
                            onChange={(e) => setConfirmPin(e.target.value)}
                            placeholder="Confirm PIN"
                            className="flex-1 px-3 py-2 text-sm bg-vault-elevated border border-vault-border text-vault-text placeholder:text-vault-muted focus:border-vault-accent focus:outline-none transition-colors"
                            disabled={isRegistering}
                          />
                          <div className="px-3 py-2" />
                        </div>
                      </div>

                      {error && (
                        <div className="p-2 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400">
                          {error}
                        </div>
                      )}

                      <p className="text-xs text-vault-muted">
                        • Use only digits (0-9)
                        <br />• Minimum 4 digits
                        <br />• Keep it secret and memorable
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pt-4">
                  <button
                    onClick={() => {
                      setStep("view");
                      setPin("");
                      setConfirmPin("");
                      setError(null);
                    }}
                    disabled={isRegistering}
                    className="flex-1 px-4 py-2 text-sm text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-vault-border"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleRegister}
                    disabled={isRegistering || !pin || !confirmPin}
                    className="flex-1 px-4 py-2 text-sm bg-vault-accent text-vault-bg font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {isRegistering ? (
                      <>
                        <Loader size={14} className="animate-spin" />
                        Creating...
                      </>
                    ) : (
                      "Create PIN"
                    )}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
