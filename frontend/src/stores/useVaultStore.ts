import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Vault, VaultMap } from "@/components/vault/types";

export interface ShareDraft {
  mode: "full" | "selected";
  sharedIds: string[];
  updatedAt: number;
}

interface VaultState {
  theme: string;
  setTheme: (theme: string) => void;

  vaults: VaultMap;
  setVaults: (vaults: VaultMap) => void;
  upsertVault: (vault: Vault) => void;
  removeVault: (id: string) => void;

  knownVaultIds: string[];
  setKnownVaultIds: (ids: string[]) => void;
  addKnownVault: (id: string) => void;
  removeKnownVault: (id: string) => void;

  sessionTokens: Record<string, string>;
  setSessionToken: (vaultId: string, token: string | null) => void;

  selection: Record<string, string[]>;
  setSelection: (vaultId: string, ids: string[]) => void;
  clearSelection: (vaultId: string) => void;

  shareDrafts: Record<string, ShareDraft>;
  setShareDraft: (vaultId: string, draft: ShareDraft) => void;
  clearShareDraft: (vaultId: string) => void;
}

export const useVaultStore = create<VaultState>()(
  persist(
    (set) => ({
      theme: "dark",
      setTheme: (theme) => set({ theme }),

      vaults: {},
      setVaults: (vaults) => set({ vaults }),
      upsertVault: (vault) =>
        set((state) => ({ vaults: { ...state.vaults, [vault.id]: vault } })),
      removeVault: (id) =>
        set((state) => {
          const vaults = { ...state.vaults };
          delete vaults[id];
          return { vaults };
        }),

      knownVaultIds: [],
      setKnownVaultIds: (knownVaultIds) => set({ knownVaultIds }),
      addKnownVault: (id) =>
        set((state) => ({
          knownVaultIds: state.knownVaultIds.includes(id)
            ? state.knownVaultIds
            : [...state.knownVaultIds, id],
        })),
      removeKnownVault: (id) =>
        set((state) => ({
          knownVaultIds: state.knownVaultIds.filter((vaultId) => vaultId !== id),
        })),

      sessionTokens: {},
      setSessionToken: (vaultId, token) =>
        set((state) => {
          const sessionTokens = { ...state.sessionTokens };
          if (token) sessionTokens[vaultId] = token;
          else delete sessionTokens[vaultId];
          return { sessionTokens };
        }),

      selection: {},
      setSelection: (vaultId, ids) =>
        set((state) => ({ selection: { ...state.selection, [vaultId]: ids } })),
      clearSelection: (vaultId) =>
        set((state) => {
          const selection = { ...state.selection };
          delete selection[vaultId];
          return { selection };
        }),

      shareDrafts: {},
      setShareDraft: (vaultId, draft) =>
        set((state) => ({
          shareDrafts: { ...state.shareDrafts, [vaultId]: draft },
        })),
      clearShareDraft: (vaultId) =>
        set((state) => {
          const shareDrafts = { ...state.shareDrafts };
          delete shareDrafts[vaultId];
          return { shareDrafts };
        }),
    }),
    {
      name: "media-vault-store",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        theme: state.theme,
        knownVaultIds: state.knownVaultIds,
        sessionTokens: state.sessionTokens,
        selection: state.selection,
        shareDrafts: state.shareDrafts,
      }),
    },
  ),
);
