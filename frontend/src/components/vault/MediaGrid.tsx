import { memo, useMemo } from 'react';
import { Star, Play, CheckSquare, Square } from 'lucide-react';
import { VaultImage, VaultVideoThumb } from './mediaThumbs';
import { isImageMedia, isVideoMedia } from './mediaType';
import type { MediaItem, ViewMode } from './types';

interface MediaGridProps {
  items: MediaItem[];
  viewMode: ViewMode;
  sharedIds: string[];

  shareMode: 'full' | 'selected';
  shareSelection: Set<string>;
  showShareCheckboxes: boolean;
  onToggleShareItem: (id: string) => void;

  selectMode: boolean;
  selected: Set<string>;
  onToggleSelectItem: (id: string) => void;

  onPreview: (index: number) => void;
  onToggleStar: (id: string) => void;
  onUpload: () => void;
}

export function MediaGrid({
  items,
  viewMode,
  sharedIds,
  shareMode,
  shareSelection,
  showShareCheckboxes,
  onToggleShareItem,
  selectMode,
  selected,
  onToggleSelectItem,
  onPreview,
  onToggleStar,
  onUpload,
}: MediaGridProps) {
  // A Set keeps selection lookups O(1); the previous `includes()` per tile made
  // multi-select quadratic with a few hundred items.
  const sharedSet = useMemo(() => new Set(sharedIds), [sharedIds]);
  const shareModeSelected = showShareCheckboxes && shareMode === 'selected';

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 px-4 text-center">
        <p className="text-sm text-vault-muted mb-4">No media</p>
        <button onClick={onUpload} className="px-4 py-2.5 bg-vault-accent text-vault-bg text-sm font-medium hover:opacity-90 transition-opacity">
          Upload
        </button>
      </div>
    );
  }

  if (viewMode === 'grid') {
    return (
      <div className="px-2 py-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-0.5">
        {items.map((item, idx) => (
          <GridTile
            key={item.id}
            item={item}
            index={idx}
            isShared={sharedSet.has(item.id)}
            isSelectedForShare={shareModeSelected && shareSelection.has(item.id)}
            isSelected={selectMode && !showShareCheckboxes && selected.has(item.id)}
            selectMode={selectMode}
            showShareCheckboxes={showShareCheckboxes}
            onPreview={onPreview}
            onToggleSelectItem={onToggleSelectItem}
            onToggleShareItem={onToggleShareItem}
            onToggleStar={onToggleStar}
          />
        ))}
      </div>
    );
  }

  return (
    <div>
      {items.map((item, idx) => (
        <ListTile
          key={item.id}
          item={item}
          index={idx}
          isShared={sharedSet.has(item.id)}
          isSelectedForShare={shareModeSelected && shareSelection.has(item.id)}
          isSelected={selectMode && !showShareCheckboxes && selected.has(item.id)}
          selectMode={selectMode}
          showShareCheckboxes={showShareCheckboxes}
          onPreview={onPreview}
          onToggleSelectItem={onToggleSelectItem}
          onToggleShareItem={onToggleShareItem}
          onToggleStar={onToggleStar}
        />
      ))}
    </div>
  );
}

interface TileProps {
  item: MediaItem;
  index: number;
  isShared: boolean;
  isSelectedForShare: boolean;
  isSelected: boolean;
  selectMode: boolean;
  showShareCheckboxes: boolean;
  onPreview: (index: number) => void;
  onToggleSelectItem: (id: string) => void;
  onToggleShareItem: (id: string) => void;
  onToggleStar: (id: string) => void;
}

const GridTile = memo(function GridTile({
  item,
  index,
  isShared,
  isSelectedForShare,
  isSelected,
  selectMode,
  showShareCheckboxes,
  onPreview,
  onToggleSelectItem,
  onToggleShareItem,
  onToggleStar,
}: TileProps) {
  const activate = () => {
    if (showShareCheckboxes) onToggleShareItem(item.id);
    else if (selectMode) onToggleSelectItem(item.id);
    else onPreview(index);
  };

  return (
    <div
      className={`group relative cursor-pointer overflow-hidden ${
        isSelected ? 'ring-2 ring-vault-accent ring-inset' : ''
      } ${isSelectedForShare ? 'ring-2 ring-vault-accent ring-inset' : ''}`}
      onClick={activate}
    >
      <div className="aspect-square relative bg-vault-elevated">
        {isImageMedia(item) && item.url ? (
          <VaultImage
            media={item}
            className="w-full h-full object-cover"
            priority={index < 6}
            width={480}
          />
        ) : isVideoMedia(item) && item.url ? (
          <>
            <VaultVideoThumb media={item} className="w-full h-full object-cover" width={480} />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-8 h-8 rounded-full bg-black/50 flex items-center justify-center">
                <Play size={14} className="text-white ml-0.5" />
              </div>
            </div>
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Play size={20} className="text-vault-muted" />
          </div>
        )}

        {item.type === 'video' && item.duration && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 bg-black/70 text-white text-[10px] font-mono">{item.duration}</span>
        )}
        <button
          onClick={e => { e.stopPropagation(); onToggleStar(item.id); }}
          aria-label={item.starred ? 'Remove star' : 'Add star'}
          className="absolute top-1.5 right-1.5 w-8 h-8 flex items-center justify-center opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
        >
          <Star size={14} className={item.starred ? 'fill-white text-white' : 'text-white/60'} />
        </button>
        {showShareCheckboxes && (
          <div className="absolute top-1.5 left-1.5">
            {isSelectedForShare ? <CheckSquare size={16} className="text-vault-accent" /> : <Square size={16} className="text-white/60" />}
          </div>
        )}
        {selectMode && !showShareCheckboxes && (
          <div className="absolute top-1.5 left-1.5">
            {isSelected ? <CheckSquare size={16} className="text-vault-accent" /> : <Square size={16} className="text-white/60" />}
          </div>
        )}
        {isShared && !showShareCheckboxes && (
          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 bg-vault-success/90 text-white text-[9px] font-medium rounded">
            Shared
          </span>
        )}
      </div>
    </div>
  );
});

const ListTile = memo(function ListTile({
  item,
  index,
  isShared,
  isSelectedForShare,
  isSelected,
  selectMode,
  showShareCheckboxes,
  onPreview,
  onToggleSelectItem,
  onToggleShareItem,
}: TileProps) {
  const activate = () => {
    if (showShareCheckboxes) onToggleShareItem(item.id);
    else if (selectMode) onToggleSelectItem(item.id);
    else onPreview(index);
  };

  return (
    <div
      className={`flex items-center gap-3 px-4 py-3 border-b border-vault-border/40 cursor-pointer hover:bg-vault-elevated transition-colors ${
        isSelected ? 'ring-2 ring-vault-accent ring-inset' : ''
      } ${isSelectedForShare ? 'ring-2 ring-vault-accent ring-inset' : ''}`}
      onClick={activate}
    >
      <div className="w-10 h-10 overflow-hidden bg-vault-elevated flex-shrink-0 relative">
        {isImageMedia(item) && item.url ? (
          <VaultImage media={item} className="w-full h-full object-cover" width={160} sizes="40px" />
        ) : isVideoMedia(item) && item.url ? (
          <>
            <VaultVideoThumb media={item} className="w-full h-full object-cover" width={160} />
            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
              <Play size={10} className="text-white ml-0.5" />
            </div>
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center"><Play size={14} className="text-vault-muted" /></div>
        )}
        {isSelectedForShare && (
          <div className="absolute top-1 left-1">
            <CheckSquare size={14} className="text-vault-accent" />
          </div>
        )}
        {isSelected && !showShareCheckboxes && (
          <div className="absolute top-1 left-1">
            <CheckSquare size={14} className="text-vault-accent" />
          </div>
        )}
        {isShared && !showShareCheckboxes && !isSelected && (
          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-vault-success/90 text-white text-[8px] font-medium rounded">
            Shared
          </span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm text-vault-text truncate">{item.name}</p>
        <p className="text-xs text-vault-muted">{item.size} · {item.date}</p>
      </div>
    </div>
  );
});
