import { useEffect, useState, type FormEvent } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { AdminButton, AdminError, AdminInput } from "./AdminUI";
import { adminApi, AdminApiError } from "../adminApi";

export function ReauthDialog({
  open,
  onSuccess,
  onCancel,
}: {
  open: boolean;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPassword("");
      setError(null);
      setLoading(false);
    }
  }, [open]);

  if (!open) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) return;
    setLoading(true);
    setError(null);
    try {
      await adminApi.reauth(password);
      setPassword("");
      onSuccess();
    } catch (reauthError) {
      setError(
        reauthError instanceof AdminApiError
          ? reauthError.message
          : reauthError instanceof Error
            ? reauthError.message
            : "Could not confirm your password",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 px-4 py-6">
      <form
        onSubmit={(event) => void submit(event)}
        className="my-auto w-full max-w-sm border border-vault-border bg-vault-surface p-4 shadow-2xl sm:p-5"
      >
        <div className="mb-4 flex items-start gap-3">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-text">
            <ShieldCheck size={17} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-vault-text">Confirm your password</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-vault-muted">
              This action can change or destroy data. The confirmation is valid for 60 seconds.
            </p>
          </div>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
            Admin password
          </span>
          <AdminInput
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </label>

        {error && <div className="mt-3"><AdminError>{error}</AdminError></div>}

        <div className="mt-5 flex items-center justify-end gap-2">
          <AdminButton variant="ghost" onClick={onCancel} disabled={loading}>
            Cancel
          </AdminButton>
          <AdminButton type="submit" variant="primary" disabled={loading || !password}>
            {loading && <Loader2 size={14} className="animate-spin" />}
            Confirm
          </AdminButton>
        </div>
      </form>
    </div>
  );
}
