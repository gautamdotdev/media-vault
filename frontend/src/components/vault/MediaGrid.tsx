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
        {items.map((item, idx) => {
          const isShared = sharedIds.includes(item.id);
          const isSelectedForShare = showShareCheckboxes && shareMode === 'selected' && shareSelection.has(item.id);
          const isInRegularSelectMode = selectMode && selected.has(item.id);

          return (
            <div
              key={item.id}
              className={`group relative cursor-pointer overflow-hidden ${
                isInRegularSelectMode ? 'ring-2 ring-vault-accent ring-inset' : ''
              } ${showShareCheckboxes && isSelectedForShare ? 'ring-2 ring-vault-accent ring-inset' : ''}`}
              onClick={() => {
                if (showShareCheckboxes) onToggleShareItem(item.id);
                else if (selectMode) onToggleSelectItem(item.id);
                else onPreview(idx);
              }}
            >
              <div className="aspect-square relative bg-vault-elevated">
                {isImageMedia(item) && item.url ? (
                  <VaultImage media={item} className="w-full h-full object-cover" />
                ) : isVideoMedia(item) && item.url ? (
                  <>
                    <VaultVideoThumb media={item} className="w-full h-full object-cover" />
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
                  className="absolute top-1.5 right-1.5 w-7 h-7 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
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
                    {isInRegularSelectMode ? <CheckSquare size={16} className="text-vault-accent" /> : <Square size={16} className="text-white/60" />}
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
        })}
      </div>
    );
  }

  return (
    <div>
      {items.map((item, idx) => {
        const isShared = sharedIds.includes(item.id);
        const isSelectedForShare = showShareCheckboxes && shareMode === 'selected' && shareSelection.has(item.id);
        const isInRegularSelectMode = selectMode && selected.has(item.id);

        return (
          <div
            key={item.id}
            className={`flex items-center gap-3 px-4 py-3 border-b border-vault-border/40 cursor-pointer hover:bg-vault-elevated transition-colors ${
              isInRegularSelectMode ? 'ring-2 ring-vault-accent ring-inset' : ''
            } ${showShareCheckboxes && isSelectedForShare ? 'ring-2 ring-vault-accent ring-inset' : ''}`}
            onClick={() => {
              if (showShareCheckboxes) onToggleShareItem(item.id);
              else if (selectMode) onToggleSelectItem(item.id);
              else onPreview(idx);
            }}
          >
            <div className="w-10 h-10 overflow-hidden bg-vault-elevated flex-shrink-0 relative">
              {isImageMedia(item) && item.url ? (
                <VaultImage media={item} className="w-full h-full object-cover" />
              ) : isVideoMedia(item) && item.url ? (
                <>
                  <VaultVideoThumb media={item} className="w-full h-full object-cover" />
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
              {isInRegularSelectMode && !showShareCheckboxes && (
                <div className="absolute top-1 left-1">
                  <CheckSquare size={14} className="text-vault-accent" />
                </div>
              )}
              {isShared && !showShareCheckboxes && !isInRegularSelectMode && (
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
      })}
    </div>
  );
}
