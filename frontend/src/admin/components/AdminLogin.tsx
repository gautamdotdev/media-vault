import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, Loader2, LockKeyhole, ShieldAlert } from "lucide-react";
import { AdminButton, AdminInput } from "./AdminUI";
import { adminApi, AdminApiError } from "../adminApi";
import { setAdminSession } from "../adminSession";

export function AdminLogin() {
  const [vaultId, setVaultId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!vaultId.trim() || !password) return;
    setLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      const result = await adminApi.login(vaultId.trim(), password);
      setPassword("");
      setAdminSession(result);
    } catch (loginError) {
      if (loginError instanceof AdminApiError) {
        setError(loginError.message);
        setErrorCode(loginError.code);
      } else {
        setError(loginError instanceof Error ? loginError.message : "Could not sign in");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-vault-bg px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center border border-vault-border bg-vault-surface text-vault-text">
            <LockKeyhole size={22} />
          </div>
          <h1 className="text-base font-semibold text-vault-text">Admin console</h1>
          <p className="mt-1 text-[11px] text-vault-muted">Media Vault administration</p>
        </div>

        <form onSubmit={(event) => void submit(event)} className="border border-vault-border bg-vault-surface p-5">
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
                Admin vault ID
              </span>
              <AdminInput
                value={vaultId}
                onChange={(event) => setVaultId(event.target.value)}
                placeholder="vault ID"
                autoComplete="username"
                spellCheck={false}
                autoFocus
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
                Password
              </span>
              <div className="relative">
                <AdminInput
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Vault password"
                  autoComplete="current-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-0 top-0 flex h-full w-10 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            {error && (
              <div className="flex items-start gap-2 border border-vault-danger/25 bg-vault-danger/5 px-3 py-2 text-[11px] leading-relaxed text-vault-danger">
                <ShieldAlert size={14} className="mt-0.5 flex-shrink-0" />
                <span className="min-w-0 break-words">
                  {error}
                  {errorCode === "FEATURE_NOT_CONFIGURED" && (
                    <span className="mt-1 block text-vault-muted">
                      Add this vault to ADMIN_VAULT_IDS, or mark it isAdmin in MongoDB (npm run admin:vaults), then try again.
                    </span>
                  )}
                </span>
              </div>
            )}

            <AdminButton
              type="submit"
              variant="primary"
              className="w-full"
              disabled={loading || !vaultId.trim() || !password}
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <LockKeyhole size={14} />}
              {loading ? "Signing in…" : "Sign in"}
            </AdminButton>
          </div>
        </form>

        <div className="mt-4 space-y-2 border border-vault-border/60 px-3 py-3 text-[10px] leading-relaxed text-vault-muted">
          <p>
            The admin token is kept in memory only. Refreshing or closing this tab signs you out.
          </p>
          <p>
            Nothing is written to local storage, session storage, IndexedDB or cookies. Destructive
            actions require your password again.
          </p>
        </div>

        <a
          href="/"
          className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-vault-muted transition-colors hover:text-vault-text"
        >
          <ArrowLeft size={13} /> Back to Media Vault
        </a>
      </div>
    </div>
  );
}
