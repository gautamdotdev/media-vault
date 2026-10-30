import { useEffect, useState, type FormEvent } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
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
    <BottomSheet
      open={open}
      onOpenChange={(next) => { if (!next) onCancel(); }}
      title="Confirm your password"
      description="This action can change or destroy data. The confirmation is valid for 60 seconds."
      hideClose={loading}
      footer={
        <div className="flex items-center justify-end gap-2">
          <AdminButton variant="ghost" onClick={onCancel} disabled={loading}>
            Cancel
          </AdminButton>
          <AdminButton
            type="submit"
            form="admin-reauth-form"
            variant="primary"
            disabled={loading || !password}
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            Confirm
          </AdminButton>
        </div>
      }
    >
      <form id="admin-reauth-form" onSubmit={(event) => void submit(event)} className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center bg-vault-elevated text-vault-text">
            <ShieldCheck size={17} />
          </div>
          <p className="text-[11px] leading-relaxed text-vault-muted">
            Re-enter the administrator password to continue.
          </p>
        </div>

        <label className="block">
          <span className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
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

        {error && <AdminError>{error}</AdminError>}
      </form>
    </BottomSheet>
  );
}
