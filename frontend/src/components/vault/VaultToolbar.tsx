import { useEffect } from 'react';
import {
  ArrowLeft, Search, Upload, X, Grid3X3, List,
  CheckSquare, MoreHorizontal, RefreshCw, Share2, Settings,
  Sun, Moon, Shield, Star, Trash2, CheckCheck, HardDrive,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useIsMobile } from '@/hooks/use-mobile';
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
  onOpenAsAdmin: () => void;

  filter: FilterOption;
  onFilterChange: (filter: FilterOption) => void;
  filterTabs: FilterTab[];

  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;

  selectMode: boolean;
  onToggleSelectMode: () => void;
  selectedCount: number;
  totalCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onStarSelected: () => void;
  onRemoveSelected: () => void;
  isAdmin: boolean;
  trashCount: number;
  onOpenTrash: () => void;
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
  onOpenAsAdmin,
  filter,
  onFilterChange,
  filterTabs,
  viewMode,
  onViewModeChange,
  selectMode,
  onToggleSelectMode,
  selectedCount,
  totalCount,
  onSelectAll,
  onDeselectAll,
  onStarSelected,
  onRemoveSelected,
  isAdmin,
  trashCount,
  onOpenTrash,
}: VaultToolbarProps) {
  const isMobile = useIsMobile();
  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  useEffect(() => {
    if (!menuOpen || isMobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onToggleMenu();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen, isMobile, onToggleMenu]);

  const menuItems = (
    <>
      <MenuRow icon={<Share2 size={18} />} label="Share access" onClick={onShare} />
      <MenuRow
        icon={theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        label={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        onClick={onToggleTheme}
      />
      <MenuRow icon={<Settings size={18} />} label="Vault settings" onClick={onOpenSettings} />
      <div className="mt-2 border-t border-vault-border pt-2">
        {isAdmin ? (
          <MenuRow
            icon={<HardDrive size={18} />}
            label="Open admin console"
            onClick={onOpenAsAdmin}
          />
        ) : (
          <MenuRow
            icon={<Shield size={18} />}
            label="Admin console"
            onClick={() => { window.location.assign('/admin'); }}
          />
        )}
      </div>
    </>
  );

  return (
    <div className="safe-top z-30 flex-shrink-0 border-b border-vault-border bg-vault-bg/95 backdrop-blur">
      {selectMode ? (
        <div className="flex min-h-14 items-center gap-2 px-page">
          <button
            onClick={onToggleSelectMode}
            aria-label="Exit selection mode"
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
          >
            <X size={20} />
          </button>
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-vault-text" aria-live="polite">
            {selectedCount} selected
          </p>
          <button
            onClick={allSelected ? onDeselectAll : onSelectAll}
            aria-label={allSelected ? 'Deselect all' : 'Select all'}
            className="flex min-h-11 flex-shrink-0 items-center gap-2 px-2 text-xs font-medium text-vault-text transition-colors hover:bg-vault-elevated sm:px-3"
          >
            <CheckCheck size={16} />
            <span className="hidden whitespace-nowrap min-[360px]:inline">
              {allSelected ? 'Deselect all' : 'Select all'}
            </span>
          </button>
          <button
            onClick={onStarSelected}
            disabled={selectedCount === 0}
            aria-label="Star selected"
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-30"
          >
            <Star size={18} />
          </button>
          <button
            onClick={onRemoveSelected}
            disabled={selectedCount === 0}
            aria-label="Move selected to Trash"
            className="flex h-11 w-11 items-center justify-center text-vault-danger transition-colors hover:bg-vault-danger/10 disabled:opacity-30"
          >
            <Trash2 size={18} />
          </button>
        </div>
      ) : (
        <div className="flex min-h-14 items-center gap-2 px-page">
          <button
            onClick={onLock}
            aria-label="Lock vault"
            className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-vault-text">{vaultName}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={onToggleSearch}
              aria-label="Search vault"
              aria-expanded={searchOpen}
              className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
            >
              <Search size={18} />
            </button>
            <button
              onClick={onUpload}
              aria-label="Upload media"
              className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
            >
              <Upload size={18} />
            </button>
            <button
              onClick={onRefresh}
              disabled={refreshing}
              title="Sync media"
              aria-label="Sync media"
              className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
            >
              <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={onOpenTrash}
              title={trashCount > 0 ? `Trash (${trashCount})` : 'Trash'}
              aria-label={trashCount > 0 ? `Trash (${trashCount})` : 'Trash'}
              className="relative flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
            >
              <Trash2 size={18} />
              {trashCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center bg-vault-danger px-1 text-[9px] font-semibold leading-none text-white">
                  {trashCount > 99 ? '99+' : trashCount}
                </span>
              )}
            </button>
            <div className="relative">
              <button
                onClick={onToggleMenu}
                aria-label="Vault menu"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
              >
                <MoreHorizontal size={18} />
              </button>
              {!isMobile && menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={onToggleMenu} />
                  <div className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden border border-vault-border bg-vault-surface p-1 shadow-xl" role="menu">
                    {menuItems}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {isMobile && (
        <BottomSheet open={menuOpen} onOpenChange={onToggleMenu} title="Vault menu" bodyClassName="px-2 pb-4">
          <div role="menu" aria-label="Vault menu">{menuItems}</div>
        </BottomSheet>
      )}

      {searchOpen && !selectMode && (
        <div className="px-page pb-3">
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted"
            />
            <input
              autoFocus
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search..."
              aria-label="Search vault media"
              className="min-h-11 w-full border border-vault-border bg-vault-elevated py-2 pl-10 pr-10 text-sm text-vault-text placeholder:text-vault-muted/60 transition-colors focus:border-vault-muted focus:outline-none"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      {!selectMode && (
        <div className="flex items-center gap-2 px-page pb-2">
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto no-scrollbar" role="tablist" aria-label="Filter media">
            {filterTabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => onFilterChange(tab.key)}
                role="tab"
                aria-selected={filter === tab.key}
                className={`min-h-11 whitespace-nowrap px-3 text-xs font-medium transition-colors ${
                  filter === tab.key
                    ? 'bg-vault-accent text-vault-bg'
                    : 'text-vault-muted hover:text-vault-text'
                }`}
              >
                {tab.label} {tab.count > 0 && tab.count}
              </button>
            ))}
          </div>
          <div className="flex flex-shrink-0 items-center gap-1">
            <button
              onClick={() => onViewModeChange('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              className={`flex h-11 w-11 items-center justify-center transition-colors ${
                viewMode === 'grid' ? 'text-vault-text' : 'text-vault-muted hover:text-vault-text'
              }`}
            >
              <Grid3X3 size={16} />
            </button>
            <button
              onClick={() => onViewModeChange('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              className={`flex h-11 w-11 items-center justify-center transition-colors ${
                viewMode === 'list' ? 'text-vault-text' : 'text-vault-muted hover:text-vault-text'
              }`}
            >
              <List size={16} />
            </button>
            <button
              onClick={onToggleSelectMode}
              aria-label="Select items"
              aria-pressed={selectMode}
              className="flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
              title="Select items"
            >
              <CheckSquare size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuRow({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      role="menuitem"
      className="flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm text-vault-text transition-colors hover:bg-vault-elevated"
    >
      <span className="text-vault-muted">{icon}</span>
      {label}
    </button>
  );
}
