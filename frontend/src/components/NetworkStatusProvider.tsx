import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { syncPendingOperations, registerSyncListeners } from "@/lib/sync";

interface NetworkStatusContextType {
  isOnline: boolean;
  wasOffline: boolean;
  syncStatus: "idle" | "syncing" | "synced" | "error";
  lastSynced: number | null;
}

const NetworkStatusContext = createContext<NetworkStatusContextType | null>(null);

export function NetworkStatusProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [wasOffline, setWasOffline] = useState(false);
  const [syncStatus, setSyncStatus] = useState<NetworkStatusContextType["syncStatus"]>("idle");
  const [lastSynced, setLastSynced] = useState<number | null>(null);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    setWasOffline(!navigator.onLine);
  }, []);

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      setWasOffline(true);
      setSyncStatus("syncing");
      
      try {
        await syncPendingOperations();
        setSyncStatus("synced");
        setLastSynced(Date.now());
        setTimeout(() => setSyncStatus("idle"), 3000);
      } catch (error) {
        console.error("Sync failed:", error);
        setSyncStatus("error");
        setTimeout(() => setSyncStatus("idle"), 3000);
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      setWasOffline(true);
      setSyncStatus("idle");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    registerSyncListeners();

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <NetworkStatusContext.Provider value={{ isOnline, wasOffline, syncStatus, lastSynced }}>
      {children}
    </NetworkStatusContext.Provider>
  );
}

export function useNetworkStatus() {
  const context = useContext(NetworkStatusContext);
  if (!context) {
    throw new Error("useNetworkStatus must be used within a NetworkStatusProvider");
  }
  return context;
}