import {
  ArrowLeft, Search, Upload, X, Grid3X3, List,
  CheckSquare, MoreHorizontal, RefreshCw, Archive,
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
  onExport: () => void;
  exporting: boolean;
  hasMedia: boolean;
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
  onExport,
  exporting,
  hasMedia,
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
        <button onClick={onLock} className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-vault-text truncate">{vaultName}</p>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onToggleSearch} className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
            <Search size={18} />
          </button>
          <button onClick={onUpload} className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
            <Upload size={18} />
          </button>
          <button
            onClick={onRefresh}
            disabled={refreshing}
            title="Sync media"
            className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-40"
          >
            <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <div className="relative">
            <button onClick={onToggleMenu} className="w-9 h-9 flex items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors">
              <MoreHorizontal size={18} />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={onToggleMenu} />
                <div className="absolute right-0 top-full mt-1 z-50 w-44 bg-vault-surface border border-vault-border shadow-lg">
                  <button onClick={onShare} className="w-full px-3 py-2.5 text-left text-sm text-vault-text hover:bg-vault-elevated transition-colors">Share access</button>
                  <button onClick={onToggleTheme} className="w-full px-3 py-2.5 text-left text-sm text-vault-text hover:bg-vault-elevated transition-colors">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
                  <div className="border-t border-vault-border" />
                  <button onClick={onExport} disabled={exporting || !hasMedia} className="w-full px-3 py-2.5 text-left text-sm text-vault-text hover:bg-vault-elevated transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"><Archive size={14} /> Export media</button>
                  <div className="border-t border-vault-border" />
                  <button onClick={onOpenSettings} className="w-full px-3 py-2.5 text-left text-sm text-vault-muted hover:bg-vault-elevated transition-colors">Vault settings</button>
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
          <button onClick={() => onViewModeChange('grid')} className={`w-8 h-8 flex items-center justify-center transition-colors ${viewMode === 'grid' ? 'text-vault-text' : 'text-vault-muted hover:text-vault-text'}`}>
            <Grid3X3 size={16} />
          </button>
          <button onClick={() => onViewModeChange('list')} className={`w-8 h-8 flex items-center justify-center transition-colors ${viewMode === 'list' ? 'text-vault-text' : 'text-vault-muted hover:text-vault-text'}`}>
            <List size={16} />
          </button>
          <button
            onClick={onToggleSelectMode}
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
