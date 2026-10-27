import {
  ArrowLeft, Search, Upload, X, Grid3X3, List,
  CheckSquare, MoreHorizontal, RefreshCw, Share2, Settings,
  Sun, Moon, Shield,
} from 'lucide-react';
import type { FilterOption, ViewMode } from './types';

export interface FilterTab {
  key: FilterOption;
  label: string;
  count: number;
}

interface VaultToolbarProps {
  vaultName: string;
  onLock: () => void;

  searchOpen: boolean;
  onToggleSearch: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;

  onUpload: () => void;
  onRefresh: () => void;
  refreshing: boolean;

  menuOpen: boolean;
  onToggleMenu: () => void;
  onShare: () => void;
  theme: string;
  onToggleTheme: () => void;
  onOpenSettings: () => void;

  filter: FilterOption;
  onFilterChange: (filter: FilterOption) => void;
  filterTabs: FilterTab[];

  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  selectMode: boolean;
  onToggleSelectMode: () => void;
}

export function VaultToolbar({
  vaultName,
  onLock,
  searchOpen,
  onToggleSearch,
  searchQuery,
  onSearchChange,
  onUpload,
  onRefresh,
  refreshing,
  menuOpen,
  onToggleMenu,
  onShare,
  theme,
  onToggleTheme,
  onOpenSettings,
  filter,
  onFilterChange,
  filterTabs,
  viewMode,
  onViewModeChange,
  selectMode,
  onToggleSelectMode,
}: VaultToolbarProps) {
  return (
    <div className="flex-shrink-0 border-b border-vault-border">
      <div className="flex items-center gap-3 px-4 h-14">
        <button onClick={onLock} aria-label="Lock vault" className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-vault-text truncate">{vaultName}</p>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onToggleSearch} aria-label="Search vault" className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
            <Search size={18} />
          </button>
          <button onClick={onUpload} aria-label="Upload media" className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
            <Upload size={18} />
          </button>
          <button
            onClick={onRefresh}
            disabled={refreshing}
            title="Sync media"
            aria-label="Sync media"
            className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-40"
          >
            <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <div className="relative">
            <button
              onClick={onToggleMenu}
              aria-label="Vault menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors"
            >
              <MoreHorizontal size={18} />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={onToggleMenu} />
                <div className="absolute right-0 top-full z-50 mt-1 w-52 overflow-hidden border border-vault-border bg-vault-surface p-1 shadow-xl">
                  <button
                    onClick={onShare}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-vault-text transition-colors hover:bg-vault-elevated"
                  >
                    <Share2 size={15} className="text-vault-muted" />
                    Share access
                  </button>
                  <button
                    onClick={onToggleTheme}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-vault-text transition-colors hover:bg-vault-elevated"
                  >
                    {theme === 'dark'
                      ? <Sun size={15} className="text-vault-muted" />
                      : <Moon size={15} className="text-vault-muted" />}
                    {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                  </button>
                  <button
                    onClick={onOpenSettings}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-vault-text transition-colors hover:bg-vault-elevated"
                  >
                    <Settings size={15} className="text-vault-muted" />
                    Vault settings
                  </button>
                  <button
                    onClick={() => { window.location.assign('/admin'); }}
                    className="flex w-full items-center gap-2.5 border-t border-vault-border px-3 py-2.5 text-left text-sm text-vault-text transition-colors hover:bg-vault-elevated"
                  >
                    <Shield size={15} className="text-vault-muted" />
                    Admin console
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {searchOpen && (
        <div className="px-4 pb-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted" />
            <input
              autoFocus
              value={searchQuery}
              onChange={e => onSearchChange(e.target.value)}
              placeholder="Search..."
              className="w-full pl-9 pr-9 py-2.5 bg-vault-elevated border border-vault-border text-vault-text text-sm placeholder:text-vault-muted/60 focus:border-vault-muted focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button onClick={() => onSearchChange('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-vault-muted hover:text-vault-text">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between px-4 pb-2.5">
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {filterTabs.map(tab => (
            <button
              key={tab.key}
              onClick={() => onFilterChange(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${filter === tab.key
                ? 'bg-vault-accent text-vault-bg'
                : 'text-vault-muted hover:text-vault-text'
                }`}
            >
              {tab.label} {tab.count > 0 && tab.count}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0 ml-2">
          <button onClick={() => onViewModeChange('grid')} aria-label="Grid view" aria-pressed={viewMode === 'grid'} className={`w-8 h-8 flex items-center justify-center transition-colors ${viewMode === 'grid' ? 'text-vault-text' : 'text-vault-muted hover:text-vault-text'}`}>
            <Grid3X3 size={16} />
          </button>
          <button onClick={() => onViewModeChange('list')} aria-label="List view" aria-pressed={viewMode === 'list'} className={`w-8 h-8 flex items-center justify-center transition-colors ${viewMode === 'list' ? 'text-vault-text' : 'text-vault-muted hover:text-vault-text'}`}>
            <List size={16} />
          </button>
          <button
            onClick={onToggleSelectMode}
            aria-label={selectMode ? 'Exit selection mode' : 'Select items'}
            aria-pressed={selectMode}
            className={`w-8 h-8 flex items-center justify-center transition-colors ${selectMode ? 'text-vault-accent' : 'text-vault-muted hover:text-vault-text'}`}
            title={selectMode ? 'Exit selection' : 'Select items'}
          >
            {selectMode ? <X size={16} /> : <CheckSquare size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}
