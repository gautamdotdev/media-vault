import { useState } from "react";
import { Search, X, Lock, ChevronRight, Plus, Unlock } from "lucide-react";
import { VaultCardSkeleton } from "./Skeletons";
import type { VaultMap, ViewState } from "./types";

interface HomeViewProps {
  vaults: VaultMap;
  onOpenVault: (id: string) => void;
  onNavigate: (view: ViewState) => void;
  isLoading?: boolean;
}

export function HomeView({ vaults, onOpenVault, onNavigate, isLoading }: HomeViewProps) {
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const vaultEntries = Object.entries(vaults).filter(([id, v]) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return v.name.toLowerCase().includes(q) || id.toLowerCase().includes(q);
  });

  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <div className="safe-top flex min-h-14 flex-shrink-0 items-center justify-between gap-3 border-b border-vault-border px-page">
        <span className="text-sm font-semibold tracking-tight text-vault-text">
          VaultDrop
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSearchOpen(!searchOpen)}
            aria-label="Search vaults"
            aria-expanded={searchOpen}
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
          >
            <Search size={18} />
          </button>
          <button
            onClick={() => onNavigate("access")}
            aria-label="Access an existing vault"
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
          >
            <Unlock size={18} />
          </button>
          <button
            onClick={() => onNavigate("create")}
            aria-label="Create a vault"
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
          >
            <Plus size={18} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="flex-shrink-0 border-b border-vault-border px-page py-3">
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted"
            />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vaults..."
              aria-label="Search vaults"
              className="min-h-11 w-full border border-vault-border bg-vault-elevated py-2 pl-10 pr-10 text-sm text-vault-text placeholder:text-vault-muted transition-colors focus:border-vault-muted focus:outline-none"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Vault list */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {isLoading ? (
          <div className="mx-auto w-full max-w-3xl px-page py-4">
            <div className="divide-y divide-vault-border border-y border-vault-border">
              {Array.from({ length: 5 }).map((_, i) => (
                <VaultCardSkeleton key={i} />
              ))}
            </div>
          </div>
        ) : vaultEntries.length === 0 ? (
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-4 px-page py-16 text-center">
            <Lock size={24} className="text-vault-muted" />
            <p className="text-sm text-vault-muted">No vaults yet</p>
            <button
              onClick={() => onNavigate("create")}
              className="min-h-11 bg-vault-accent px-4 text-sm font-medium text-vault-bg transition-opacity hover:opacity-90"
            >
              Create vault
            </button>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl px-page py-4">
            <div className="divide-y divide-vault-border border-y border-vault-border">
              {vaultEntries.map(([id, vault]) => {
                const totalItems = vault.media.length;
                return (
                  <button
                    key={id}
                    onClick={() => onOpenVault(id)}
                    className="flex min-h-14 w-full items-center gap-3 py-3 text-left transition-colors hover:bg-vault-elevated"
                  >
                    <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center border border-vault-border bg-vault-elevated">
                      <Lock size={16} className="text-vault-muted" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-vault-text">
                        {vault.name}
                      </span>
                      <span className="mt-1 block text-xs text-vault-muted">
                        {totalItems} {totalItems === 1 ? "item" : "items"}
                      </span>
                    </div>
                    <ChevronRight size={16} className="flex-shrink-0 text-vault-muted" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
