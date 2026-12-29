import { memo, useCallback, useMemo, useRef } from 'react';
import { Star, Play, Check } from 'lucide-react';
import { VaultImage, VaultVideoThumb } from './mediaThumbs';
import { isImageMedia, isVideoMedia } from './mediaType';
import { useLongPress } from '@/hooks/use-long-press';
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
  /** Enter selection mode with a single item selected (long press / ctrl-click). */
  onStartSelection: (id: string) => void;
  /** Replace the selection with a range (shift-click). */
  onRangeSelect: (ids: string[]) => void;
  /** Add one item to the current selection (drag-to-select). */
  onAddToSelection: (id: string) => void;

  onPreview: (index: number) => void;
  onToggleStar: (id: string) => void;
  onUpload: () => void;
  /** Called when media is dropped onto a folder. Drop targets may live outside the grid. */
  onDropToFolder?: (folderId: string | null, mediaIds: string[]) => void;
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
  onStartSelection,
  onRangeSelect,
  onAddToSelection,
  onPreview,
  onToggleStar,
  onUpload,
}: MediaGridProps) {
  // A Set keeps selection lookups O(1); the previous `includes()` per tile made
  // multi-select quadratic with a few hundred items.
  const sharedSet = useMemo(() => new Set(sharedIds), [sharedIds]);
  const shareModeSelected = showShareCheckboxes && shareMode === 'selected';
  const anchorRef = useRef<number | null>(null);
  const dragRef = useRef<{ active: boolean; lastId: string | null }>({ active: false, lastId: null });

  const dragMedia = useCallback(
    (event: React.DragEvent, id: string) => {
      const ids = selectMode && selected.has(id) ? Array.from(selected) : [id];
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-vault-media', JSON.stringify(ids));
      event.dataTransfer.setData('text/plain', ids.join(','));
    },
    [selectMode, selected],
  );

  const startSelection = useCallback(
    (id: string, index: number) => {
      anchorRef.current = index;
      dragRef.current = { active: true, lastId: id };
      onStartSelection(id);
    },
    [onStartSelection],
  );

  const activate = useCallback(
    (item: MediaItem, index: number, event?: React.MouseEvent | React.KeyboardEvent) => {
      const multi = event && 'ctrlKey' in event && (event.ctrlKey || event.metaKey);
      const range = event && 'shiftKey' in event && event.shiftKey;

      if (showShareCheckboxes) {
        onToggleShareItem(item.id);
        return;
      }

      if (range && !showShareCheckboxes) {
        const anchor = anchorRef.current ?? index;
        const [from, to] = anchor <= index ? [anchor, index] : [index, anchor];
        onRangeSelect(items.slice(from, to + 1).map((entry) => entry.id));
        anchorRef.current = index;
        return;
      }

      if (multi) {
        anchorRef.current = index;
        if (selectMode) onToggleSelectItem(item.id);
        else onStartSelection(item.id);
        return;
      }

      if (selectMode) {
        anchorRef.current = index;
        onToggleSelectItem(item.id);
        return;
      }

      anchorRef.current = index;
      onPreview(index);
    },
    [
      items,
      onPreview,
      onRangeSelect,
      onStartSelection,
      onToggleSelectItem,
      onToggleShareItem,
      selectMode,
      showShareCheckboxes,
    ],
  );

  const handleDragMove = (event: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const tile = target instanceof Element ? target.closest<HTMLElement>('[data-media-id]') : null;
    const id = tile?.dataset.mediaId ?? null;
    if (id && id !== dragRef.current.lastId) {
      dragRef.current.lastId = id;
      onAddToSelection(id);
    }
  };

  const endDrag = () => {
    dragRef.current = { active: false, lastId: null };
  };

  const containerHandlers = {
    onPointerMove: handleDragMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onPointerLeave: endDrag,
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 px-page py-16 text-center">
        <p className="text-sm text-vault-muted">No media</p>
        <button
          onClick={onUpload}
          className="min-h-11 bg-vault-accent px-4 py-3 text-sm font-medium text-vault-bg transition-opacity hover:opacity-90"
        >
          Upload
        </button>
      </div>
    );
  }

  if (viewMode === 'grid') {
    return (
      <div
        role="listbox"
        aria-label="Media items"
        aria-multiselectable
        className="grid grid-cols-2 gap-2 px-page py-4 sm:grid-cols-3 lg:grid-cols-4"
        {...containerHandlers}
      >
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
            onActivate={activate}
            onLongPress={() => startSelection(item.id, idx)}
            onToggleStar={onToggleStar}
            onDragMedia={dragMedia}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      role="listbox"
      aria-label="Media items"
      aria-multiselectable
      className="px-page"
      {...containerHandlers}
    >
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
          onActivate={activate}
          onLongPress={() => startSelection(item.id, idx)}
          onToggleStar={onToggleStar}
          onDragMedia={dragMedia}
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
  onActivate: (item: MediaItem, index: number, event?: React.MouseEvent | React.KeyboardEvent) => void;
  onLongPress: () => void;
  onToggleStar: (id: string) => void;
  onDragMedia: (event: React.DragEvent, id: string) => void;
}

function SelectionBadge({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
        selected
          ? 'border-vault-accent bg-vault-accent text-vault-bg'
          : 'border-white/70 bg-black/35 text-transparent'
      }`}
    >
      <Check size={12} strokeWidth={3} />
    </span>
  );
}

const GridTile = memo(function GridTile({
  item,
  index,
  isShared,
  isSelectedForShare,
  isSelected,
  selectMode,
  showShareCheckboxes,
  onActivate,
  onLongPress,
  onToggleStar,
  onDragMedia,
}: TileProps) {
  const { longPressHandlers, onClick, onKeyDown } = useLongPress({
    onLongPress,
    onActivate: (event) => onActivate(item, index, event),
    disabled: showShareCheckboxes,
  });
  const selected = isSelected || isSelectedForShare;

  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={item.name}
      tabIndex={0}
      data-media-id={item.id}
      draggable={selectMode}
      onDragStart={(event) => onDragMedia(event, item.id)}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={`media-surface group relative cursor-pointer select-none overflow-hidden outline-none transition-shadow ${
        selected ? 'ring-2 ring-inset ring-vault-accent' : 'ring-1 ring-inset ring-transparent'
      }`}
      {...longPressHandlers}
    >
      <div className="relative aspect-square overflow-hidden bg-vault-elevated">
        {isImageMedia(item) && item.url ? (
          <VaultImage
            media={item}
            className="h-full w-full object-cover"
            priority={index < 6}
            width={480}
          />
        ) : isVideoMedia(item) && item.url ? (
          <>
            <VaultVideoThumb media={item} className="h-full w-full object-cover" width={480} />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50">
                <Play size={14} className="ml-0.5 text-white" />
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Play size={20} className="text-vault-muted" />
          </div>
        )}

        {selected && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-vault-accent/10 transition-opacity"
          />
        )}

        {item.type === 'video' && item.duration && (
          <span className="pointer-events-none absolute bottom-2 right-2 bg-black/70 px-2 py-1 font-mono text-[10px] text-white">
            {item.duration}
          </span>
        )}

        <button
          onClick={(event) => {
            event.stopPropagation();
            onToggleStar(item.id);
          }}
          aria-label={item.starred ? 'Remove star' : 'Add star'}
          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-white transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <Star size={16} className={item.starred ? 'fill-white text-white' : 'text-white/70'} />
        </button>

        {(showShareCheckboxes || selectMode) && <SelectionBadge selected={selected} />}

        {isShared && !showShareCheckboxes && (
          <span className="pointer-events-none absolute bottom-2 left-2 bg-vault-success/90 px-2 py-1 text-[9px] font-medium text-white">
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
  onActivate,
  onLongPress,
  onToggleStar,
  onDragMedia,
}: TileProps) {
  const { longPressHandlers, onClick, onKeyDown } = useLongPress({
    onLongPress,
    onActivate: (event) => onActivate(item, index, event),
    disabled: showShareCheckboxes,
  });
  const selected = isSelected || isSelectedForShare;

  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={item.name}
      tabIndex={0}
      data-media-id={item.id}
      draggable={selectMode}
      onDragStart={(event) => onDragMedia(event, item.id)}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={`media-surface flex min-h-14 cursor-pointer select-none items-center gap-3 border-b border-vault-border/40 px-2 py-2 transition-colors outline-none hover:bg-vault-elevated ${
        selected ? 'bg-vault-accent/10 ring-2 ring-inset ring-vault-accent' : ''
      }`}
      {...longPressHandlers}
    >
      <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden bg-vault-elevated">
        {isImageMedia(item) && item.url ? (
          <VaultImage media={item} className="h-full w-full object-cover" width={160} sizes="48px" />
        ) : isVideoMedia(item) && item.url ? (
          <>
            <VaultVideoThumb media={item} className="h-full w-full object-cover" width={160} />
            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
              <Play size={10} className="ml-0.5 text-white" />
            </div>
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Play size={14} className="text-vault-muted" />
          </div>
        )}
        {(isSelectedForShare || isSelected) && <SelectionBadge selected />}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-vault-text">{item.name}</p>
        <p className="mt-1 truncate text-xs text-vault-muted">
          {item.size} · {item.date}
        </p>
      </div>

      <button
        onClick={(event) => {
          event.stopPropagation();
          onToggleStar(item.id);
        }}
        aria-label={item.starred ? 'Remove star' : 'Add star'}
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
      >
        <Star size={16} className={item.starred ? 'fill-current text-vault-accent' : ''} />
      </button>

      {isShared && !showShareCheckboxes && !isSelected && (
        <span className="flex-shrink-0 bg-vault-success/90 px-2 py-1 text-[9px] font-medium text-white">
          Shared
        </span>
      )}
    </div>
  );
});
