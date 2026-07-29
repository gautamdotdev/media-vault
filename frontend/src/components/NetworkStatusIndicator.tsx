import { useNetworkStatus } from "./NetworkStatusProvider";
import { Wifi, WifiOff, RefreshCw, CheckCircle, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export function NetworkStatusIndicator() {
  const { isOnline, wasOffline, syncStatus, lastSynced } = useNetworkStatus();

  if (isOnline && !wasOffline && syncStatus === "idle") {
    return null;
  }

  const getIcon = () => {
    if (!isOnline) return <WifiOff size={14} className="text-vault-warning" />;
    if (syncStatus === "syncing") return <RefreshCw size={14} className="text-vault-accent animate-spin" />;
    if (syncStatus === "synced") return <CheckCircle size={14} className="text-vault-success" />;
    if (syncStatus === "error") return <AlertCircle size={14} className="text-vault-danger" />;
    return <Wifi size={14} className="text-vault-success" />;
  };

  const getText = () => {
    if (!isOnline) return "Offline";
    if (syncStatus === "syncing") return "Syncing...";
    if (syncStatus === "synced") return "Synced";
    if (syncStatus === "error") return "Sync failed";
    return "Online";
  };

  const getColor = () => {
    if (!isOnline) return "border-vault-warning/30 bg-vault-warning/5 text-vault-warning";
    if (syncStatus === "syncing") return "border-vault-accent/30 bg-vault-accent/5 text-vault-accent";
    if (syncStatus === "synced") return "border-vault-success/30 bg-vault-success/5 text-vault-success";
    if (syncStatus === "error") return "border-vault-danger/30 bg-vault-danger/5 text-vault-danger";
    return "border-vault-border bg-vault-elevated/50 text-vault-muted";
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all ${getColor()}`}
      >
        {getIcon()}
        <span>{getText()}</span>
        {lastSynced && syncStatus !== "syncing" && (
          <span className="text-[10px] opacity-70">
            {formatTimeAgo(lastSynced)}
          </span>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function formatTimeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function OfflineBanner() {
  const { isOnline, wasOffline } = useNetworkStatus();

  if (isOnline || !wasOffline) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      className="fixed top-0 left-0 right-0 z-50 border-b border-vault-warning/30 bg-vault-warning/10 px-4 py-2 text-center text-sm text-vault-warning"
    >
      <span className="flex items-center justify-center gap-2">
        <span className="w-2 h-2 rounded-full bg-vault-warning animate-pulse" />
        You're offline. Changes will sync when you're back online.
      </span>
    </motion.div>
  );
}