import { createContext, useContext } from "react";

export type AdminNotifyType = "success" | "error" | "info";

export interface AdminConsoleContextValue {
  /**
   * Runs a destructive admin action. Prompts for a password step-up first and
   * retries once if the server reports an expired re-auth token.
   */
  runDestructive: <T>(action: () => Promise<T>) => Promise<T>;
  notify: (message: string, type?: AdminNotifyType) => void;
}

export const AdminConsoleContext = createContext<AdminConsoleContextValue>({
  runDestructive: async <T,>(action: () => Promise<T>) => action(),
  notify: () => {},
});

export function useAdminConsole(): AdminConsoleContextValue {
  return useContext(AdminConsoleContext);
}
