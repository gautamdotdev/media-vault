import { useSyncExternalStore } from "react";
import { Clock, MonitorSmartphone, ShieldCheck, Timer } from "lucide-react";
import { getAdminSnapshot, subscribeAdminSession } from "../adminSession";
import { formatDuration, formatRelative } from "../format";
import { AdminBadge, AdminCard } from "../components/AdminUI";

export function SettingsPanel() {
  const session = useSyncExternalStore(
    subscribeAdminSession,
    getAdminSnapshot,
    getAdminSnapshot,
  );

  const remaining = session.expiresAt ? Date.parse(session.expiresAt) - Date.now() : null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-sm font-semibold text-vault-text">Settings</h1>
        <p className="mt-0.5 text-[11px] leading-relaxed text-vault-muted">
          Session details and local device maintenance for this console.
        </p>
      </div>

      <AdminCard title="Admin session" description="Management is intentionally memory-only.">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Administrator</dt>
            <dd className="mt-1 text-xs font-medium text-vault-text">
              {session.admin?.name || "Administrator"}
            </dd>
            <dd className="font-mono text-[10px] text-vault-muted">{session.admin?.vaultId}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Idle expiry</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-xs text-vault-text">
              <Clock size={13} className="text-vault-muted" />
              {remaining !== null && remaining > 0 ? formatDuration(remaining) : "expired"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Absolute expiry</dt>
            <dd className="mt-1 text-xs text-vault-text">
              {session.absoluteExpiresAt ? formatRelative(session.absoluteExpiresAt) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-vault-muted">Re-auth window</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-xs text-vault-text">
              <Timer size={13} className="text-vault-muted" />
              {session.reauthTtlSeconds}s per destructive action
            </dd>
          </div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-vault-border pt-3">
          <AdminBadge tone="success">
            <ShieldCheck size={11} className="mr-1" /> memory only
          </AdminBadge>
          <AdminBadge tone="muted">rotation before idle expiry</AdminBadge>
          <AdminBadge tone="muted">server-side revocation</AdminBadge>
        </div>
      </AdminCard>

      <AdminCard
        title="Device"
        description="The console is a PWA. Add it to your home screen for a full-screen, app-like window."
      >
        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-vault-muted">
          <MonitorSmartphone size={14} className="mt-0.5 flex-shrink-0" />
          On iOS use Safari → Share → Add to Home Screen. On Android use Chrome → menu →
          Install app. Refreshing the page signs you out by design, so use the in-app
          navigation instead of reloading.
        </p>
      </AdminCard>
    </div>
  );
}
