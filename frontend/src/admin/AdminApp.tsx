import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  HardDrive,
  Inbox,
  Info,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MoreHorizontal,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { AdminLogin } from "./components/AdminLogin";
import { ReauthDialog } from "./components/ReauthDialog";
import { AdminButton } from "./components/AdminUI";
import { adminApi, ReauthRequiredError } from "./adminApi";
import { clearAdminCache } from "./adminCache";
import {
  clearAdminSession,
  getAdminSnapshot,
  getAdminToken,
  getReauthToken,
  sessionExpiresAtMs,
  subscribeAdminSession,
} from "./adminSession";
import { AdminConsoleContext, type AdminNotifyType } from "./adminContext";
import { formatDuration, formatRelative } from "./format";
import { OverviewPanel } from "./panels/OverviewPanel";
import { StoragePanel } from "./panels/StoragePanel";
import { VaultsPanel } from "./panels/VaultsPanel";
import { ArchivePanel } from "./panels/ArchivePanel";
import { RequestsPanel } from "./panels/RequestsPanel";
import { GrantsPanel } from "./panels/GrantsPanel";
import { JobsPanel } from "./panels/JobsPanel";
import { DatabasePanel } from "./panels/DatabasePanel";
import { AuditPanel } from "./panels/AuditPanel";
import { SettingsPanel } from "./panels/SettingsPanel";

type PanelId =
  | "overview"
  | "storage"
  | "vaults"
  | "archive"
  | "requests"
  | "grants"
  | "jobs"
  | "database"
  | "audit"
  | "settings";

interface PanelDefinition {
  id: PanelId;
  label: string;
  icon: typeof LayoutDashboard;
  element: ReactNode;
  /** Pinned to the phone bottom bar; everything else lives under "More". */
  primary?: boolean;
}

const PANELS: PanelDefinition[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, element: <OverviewPanel />, primary: true },
  { id: "vaults", label: "Vaults", icon: ShieldCheck, element: <VaultsPanel />, primary: true },
  { id: "jobs", label: "Upload jobs", icon: RefreshCw, element: <JobsPanel />, primary: true },
  { id: "storage", label: "Storage", icon: HardDrive, element: <StoragePanel />, primary: true },
  { id: "archive", label: "Archive", icon: Archive, element: <ArchivePanel /> },
  { id: "requests", label: "Requests", icon: Inbox, element: <RequestsPanel /> },
  { id: "grants", label: "Grants", icon: ListChecks, element: <GrantsPanel /> },
  { id: "database", label: "Database", icon: Database, element: <DatabasePanel /> },
  { id: "audit", label: "Audit log", icon: ScrollText, element: <AuditPanel /> },
  { id: "settings", label: "Settings", icon: Settings, element: <SettingsPanel /> },
];

const PRIMARY_PANELS = PANELS.filter((item) => item.primary);
const SECONDARY_PANELS = PANELS.filter((item) => !item.primary);

interface ToastItem {
  id: number;
  type: AdminNotifyType;
  message: string;
}

let toastId = 0;

export default function AdminApp() {
  const session = useSyncExternalStore(
    subscribeAdminSession,
    getAdminSnapshot,
    getAdminSnapshot,
  );
  const [panel, setPanel] = useState<PanelId>("overview");
  const [moreOpen, setMoreOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [reauthOpen, setReauthOpen] = useState(false);
  const reauthResolver = useRef<{ resolve: () => void; reject: (error: Error) => void } | null>(null);
  const refreshing = useRef(false);

  const authenticated = Boolean(session.token) && Boolean(getAdminToken());

  const notify = useCallback((message: string, type: AdminNotifyType = "info") => {
    const id = ++toastId;
    setToasts((current) => [...current.slice(-4), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4000);
  }, []);

  const promptReauth = useCallback(() => {
    if (getReauthToken()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      reauthResolver.current = { resolve, reject };
      setReauthOpen(true);
    });
  }, []);

  const runDestructive = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      await promptReauth();
      try {
        const result = await action();
        // Another panel's cached snapshot is now out of date. The caller
        // reloads its own view, and this makes the rest refetch on next visit.
        clearAdminCache();
        return result;
      } catch (error) {
        if (error instanceof ReauthRequiredError) {
          await promptReauth();
          return action();
        }
        throw error;
      }
    },
    [promptReauth],
  );

  const resolveReauth = useCallback(() => {
    setReauthOpen(false);
    reauthResolver.current?.resolve();
    reauthResolver.current = null;
  }, []);

  const cancelReauth = useCallback(() => {
    setReauthOpen(false);
    reauthResolver.current?.reject(new Error("Re-authentication cancelled"));
    reauthResolver.current = null;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await adminApi.logout();
    } catch {
      clearAdminSession();
    }
    setPanel("overview");
  }, []);

  // Clock for the session countdown.
  useEffect(() => {
    if (!authenticated) return;
    const id = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, [authenticated]);

  // Extend the server-tracked session before the JWT's idle expiry. Rotation
  // mints a new token and revokes the old jti; the absolute lifetime is kept.
  useEffect(() => {
    if (!authenticated) return;
    const tick = async () => {
      const expiresAt = sessionExpiresAtMs();
      if (!expiresAt) return;
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        clearAdminSession();
        return;
      }
      if (remaining > 120_000 || refreshing.current) return;
      refreshing.current = true;
      try {
        await adminApi.refreshSession();
      } catch {
        clearAdminSession();
      } finally {
        refreshing.current = false;
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 15_000);
    return () => window.clearInterval(id);
  }, [authenticated, session.expiresAt]);

  // Drop an expired token even if no request has been made.
  useEffect(() => {
    if (!authenticated) return;
    if (!session.expiresAt) return;
    if (Date.parse(session.expiresAt) <= Date.now()) {
      clearAdminSession();
    }
  }, [authenticated, now, session.expiresAt]);

  useEffect(() => {
    document.title = "Admin · Media Vault";
    return () => {
      document.title = "Media Vault";
    };
  }, []);

  if (!authenticated) {
    return (
      <>
        <AdminLogin />
        {toasts.length > 0 && <ToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />}
      </>
    );
  }

  const remaining = sessionExpiresAtMs() ? (sessionExpiresAtMs() as number) - now : null;
  const activePanel = PANELS.find((candidate) => candidate.id === panel) ?? PANELS[0];
  const secondaryActive = SECONDARY_PANELS.some((item) => item.id === panel);

  const selectPanel = (id: PanelId) => {
    setPanel(id);
    setMoreOpen(false);
  };

  return (
    <AdminConsoleContext.Provider value={{ runDestructive, notify }}>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-vault-bg text-vault-text">
        <header className="flex flex-shrink-0 items-center gap-2 border-b border-vault-border px-3 py-2 sm:h-14 sm:gap-3 sm:px-4 sm:py-0">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center border border-vault-border bg-vault-surface text-vault-text">
            <ShieldCheck size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-vault-text">Admin console</p>
            <p className="truncate text-[10px] text-vault-muted">
              {session.admin?.name || "Administrator"}
              <span className="hidden sm:inline"> · {session.admin?.vaultId}</span>
            </p>
          </div>

          <div className="flex flex-shrink-0 items-center gap-1.5">
            <span
              className={`hidden items-center gap-1.5 border border-vault-border px-2 py-1 text-[10px] md:flex ${
                remaining !== null && remaining < 120_000 ? "text-vault-warning" : "text-vault-muted"
              }`}
              title={session.absoluteExpiresAt ? `Absolute expiry ${formatRelative(session.absoluteExpiresAt)}` : undefined}
            >
              <Clock size={11} />
              {remaining === null ? "session" : formatDuration(remaining)}
            </span>
            <AdminButton
              size="sm"
              variant="ghost"
              className="h-9 w-9 px-0 sm:h-7 sm:w-auto sm:px-2.5"
              aria-label="Extend session"
              title="Extend session"
              onClick={() => {
                void adminApi
                  .refreshSession()
                  .then(() => notify("Session extended", "success"))
                  .catch(() => clearAdminSession());
              }}
            >
              <RefreshCw size={14} />
              <span className="hidden sm:inline">Extend</span>
            </AdminButton>
            <a
              href="/"
              aria-label="Open the vault app"
              title="Open the vault app"
              className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 border border-vault-border px-2.5 text-[11px] font-medium text-vault-text transition-colors hover:bg-vault-elevated sm:h-7"
            >
              <ExternalLink size={13} />
              <span className="hidden sm:inline">App</span>
            </a>
            <AdminButton
              size="sm"
              variant="secondary"
              className="h-9 w-9 px-0 sm:h-7 sm:w-auto sm:px-2.5"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void signOut()}
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sign out</span>
            </AdminButton>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-52 flex-shrink-0 flex-col border-r border-vault-border bg-vault-surface/40 lg:flex">
            <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {PANELS.map((item) => (
                <PanelButton
                  key={item.id}
                  item={item}
                  active={item.id === panel}
                  onClick={() => setPanel(item.id)}
                />
              ))}
            </nav>
            <div className="border-t border-vault-border p-3 text-[10px] leading-relaxed text-vault-muted">
              <p className="flex items-start gap-1.5">
                <ShieldAlert size={12} className="mt-0.5 flex-shrink-0" />
                Memory-only session. Refreshing signs you out.
              </p>
            </div>
          </aside>

          <main className="min-w-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto max-w-6xl p-3 pb-28 sm:p-4 lg:pb-16">{activePanel.element}</div>
          </main>
        </div>

        <PhoneTabBar
          primary={PRIMARY_PANELS}
          activePanel={panel}
          secondaryActive={secondaryActive}
          onSelect={selectPanel}
          onMore={() => setMoreOpen(true)}
        />
      </div>

      {moreOpen && (
        <MoreSheet
          items={SECONDARY_PANELS}
          active={panel}
          onSelect={selectPanel}
          onClose={() => setMoreOpen(false)}
        />
      )}

      <ReauthDialog open={reauthOpen} onSuccess={resolveReauth} onCancel={cancelReauth} />
      {toasts.length > 0 && (
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))}
        />
      )}
    </AdminConsoleContext.Provider>
  );
}

function PhoneTabBar({
  primary,
  activePanel,
  secondaryActive,
  onSelect,
  onMore,
}: {
  primary: PanelDefinition[];
  activePanel: PanelId;
  secondaryActive: boolean;
  onSelect: (id: PanelId) => void;
  onMore: () => void;
}) {
  return (
    <nav
      aria-label="Admin sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-vault-border bg-vault-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <div className="grid grid-cols-5">
        {primary.map((item) => {
          const Icon = item.icon;
          const active = activePanel === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium transition-colors ${
                active ? "text-vault-text" : "text-vault-muted"
              }`}
            >
              <Icon size={18} className={active ? "text-vault-accent" : ""} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          aria-label="More admin sections"
          className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium transition-colors ${
            secondaryActive ? "text-vault-text" : "text-vault-muted"
          }`}
        >
          <MoreHorizontal size={18} className={secondaryActive ? "text-vault-accent" : ""} />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}

function MoreSheet({
  items,
  active,
  onSelect,
  onClose,
}: {
  items: PanelDefinition[];
  active: PanelId;
  onSelect: (id: PanelId) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <button
        type="button"
        aria-label="Close menu"
        onClick={onClose}
        className="absolute inset-0 bg-black/60"
      />
      <div className="absolute inset-x-0 bottom-0 border-t border-vault-border bg-vault-surface pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between border-b border-vault-border px-4 py-3">
          <p className="text-xs font-semibold text-vault-text">More sections</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
          >
            <X size={16} />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 p-4">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`flex min-h-[76px] flex-col items-center justify-center gap-2 border px-2 py-3 text-[10px] font-medium transition-colors ${
                  isActive
                    ? "border-vault-accent/50 bg-vault-elevated text-vault-text"
                    : "border-vault-border text-vault-muted hover:bg-vault-elevated/60 hover:text-vault-text"
                }`}
              >
                <Icon size={18} />
                <span className="text-center leading-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}


function PanelButton({
  item,
  active,
  onClick,
  compact,
}: {
  item: PanelDefinition;
  active: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-2 px-2.5 py-2 text-left text-[11px] font-medium transition-colors ${
        active
          ? "bg-vault-elevated text-vault-text"
          : "text-vault-muted hover:bg-vault-elevated/60 hover:text-vault-text"
      } ${compact ? "w-auto flex-shrink-0 whitespace-nowrap border border-vault-border" : "w-full"}`}
    >
      <Icon size={13} />
      {item.label}
    </button>
  );
}

function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="fixed inset-x-4 bottom-20 z-[90] flex flex-col gap-1.5 lg:inset-x-auto lg:bottom-4 lg:right-4 lg:w-full lg:max-w-xs">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-start gap-2 border bg-vault-surface px-3 py-2 text-[11px] leading-relaxed shadow-xl ${
            toast.type === "success"
              ? "border-vault-success/40 text-vault-success"
              : toast.type === "error"
                ? "border-vault-danger/40 text-vault-danger"
                : "border-vault-border text-vault-text"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0" />
          ) : toast.type === "error" ? (
            <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
          ) : (
            <Info size={13} className="mt-0.5 flex-shrink-0" />
          )}
          <span className="min-w-0 flex-1 break-words">{toast.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="text-vault-muted transition-colors hover:text-vault-text"
            aria-label="Dismiss"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
