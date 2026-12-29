import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Star, Play, Check, GripVertical } from 'lucide-react';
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
  onDropToFolder,
  onPreview,
  onToggleStar,
  onUpload,
}: MediaGridProps) {
  // A Set keeps selection lookups O(1); the previous `includes()` per tile made
  // multi-select quadratic with a few hundred items.
  const sharedSet = useMemo(() => new Set(sharedIds), [sharedIds]);
  const shareModeSelected = showShareCheckboxes && shareMode === 'selected';
  const anchorRef = useRef<number | null>(null);
  const draggedAtRef = useRef(0);
  const dragRef = useRef<{ active: boolean; lastId: string | null }>({ active: false, lastId: null });
  const pointerDragRef = useRef<{
    pointerId: number;
    mediaId: string;
    ids: string[];
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ ids: string[]; x: number; y: number } | null>(null);

  const startPointerDrag = useCallback(
    (event: React.PointerEvent, id: string) => {
      pointerDragRef.current = {
        pointerId: event.pointerId,
        mediaId: id,
        ids: selectMode && selected.has(id) ? Array.from(selected) : [id],
        x: event.clientX,
        y: event.clientY,
        active: false,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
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
      if (Date.now() - draggedAtRef.current < 600) return;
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
    if (pointerDragRef.current?.active) return;
    if (!dragRef.current.active) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const tile = target instanceof Element ? target.closest<HTMLElement>('[data-media-id]') : null;
    const id = tile?.dataset.mediaId ?? null;
    if (id && id !== dragRef.current.lastId) {
      dragRef.current.lastId = id;
      onAddToSelection(id);
    }
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    handleDragMove(event);
    const pointerDrag = pointerDragRef.current;
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId || !selectMode) return;

    if (!pointerDrag.active && Math.hypot(event.clientX - pointerDrag.x, event.clientY - pointerDrag.y) < 8) {
      return;
    }

    pointerDrag.active = true;
    const ids =
      selected.has(pointerDrag.mediaId) && selectMode
        ? Array.from(selected)
        : pointerDrag.ids;
    pointerDrag.ids = ids;
    setDragPreview({ ids, x: event.clientX, y: event.clientY });
    event.preventDefault();
  };

  const endDrag = (event: React.PointerEvent) => {
    const pointerDrag = pointerDragRef.current;
    if (pointerDrag?.pointerId === event.pointerId && pointerDrag.active) {
      draggedAtRef.current = Date.now();
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const folder = target instanceof Element
        ? target.closest<HTMLElement>('[data-folder-drop-target]')
        : null;
      if (folder && onDropToFolder) {
        const folderId = folder.dataset.folderDropTarget || null;
        onDropToFolder(folderId, pointerDrag.ids);
      }
    }
    pointerDragRef.current = null;
    setDragPreview(null);
    dragRef.current = { active: false, lastId: null };
  };

  const containerHandlers = {
    onPointerMove: handlePointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 px-page py-16 text-center">
        <p className="text-sm text-vault-muted">No media</p>
        <button
          onClick={onUpload}
          className="min-h-11 rounded-full bg-vault-accent px-4 py-3 text-sm font-medium text-vault-bg transition-opacity hover:opacity-90"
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
        className="columns-2 gap-3 px-page py-4"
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
            isDragging={Boolean(dragPreview?.ids.includes(item.id))}
            onActivate={activate}
            onLongPress={() => startSelection(item.id, idx)}
            onToggleStar={onToggleStar}
            onPointerDragStart={startPointerDrag}
          />
        ))}
        {dragPreview && (
          <div
            aria-hidden
            className="pointer-events-none fixed z-[100] h-16 w-16"
            style={{ left: dragPreview.x, top: dragPreview.y, transform: 'translate(-50%, -60%)' }}
          >
            {dragPreview.ids.slice(0, 3).map((id, index) => {
              const item = items.find((entry) => entry.id === id);
              if (!item) return null;
              return (
                <div
                  key={id}
                  className="absolute inset-0 overflow-hidden rounded-md border-2 border-vault-bg bg-vault-elevated shadow-xl"
                  style={{
                    transform: `translate(${index * 4}px, ${index * 4}px) rotate(${(index - 1) * 5}deg) scale(${1 - index * 0.06})`,
                    zIndex: 3 - index,
                  }}
                >
                  {isImageMedia(item) && item.url ? (
                    <VaultImage media={item} className="h-full w-full object-cover" width={96} sizes="64px" />
                  ) : isVideoMedia(item) && item.url ? (
                    <VaultVideoThumb media={item} className="h-full w-full object-cover" width={96} />
                  ) : null}
                </div>
              );
            })}
            {dragPreview.ids.length > 1 && (
              <span className="absolute -right-2 -top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-vault-accent px-1 text-[10px] font-semibold text-vault-bg shadow">
                {dragPreview.ids.length}
              </span>
            )}
          </div>
        )}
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
          isDragging={Boolean(dragPreview?.ids.includes(item.id))}
          onActivate={activate}
          onLongPress={() => startSelection(item.id, idx)}
          onToggleStar={onToggleStar}
          onPointerDragStart={startPointerDrag}
        />
      ))}
      {dragPreview && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[100] h-16 w-16"
          style={{ left: dragPreview.x, top: dragPreview.y, transform: 'translate(-50%, -60%)' }}
        >
          {dragPreview.ids.slice(0, 3).map((id, index) => {
            const item = items.find((entry) => entry.id === id);
            if (!item) return null;
            return (
              <div
                key={id}
                className="absolute inset-0 overflow-hidden rounded-md border-2 border-vault-bg bg-vault-elevated shadow-xl"
                style={{
                  transform: `translate(${index * 4}px, ${index * 4}px) rotate(${(index - 1) * 5}deg) scale(${1 - index * 0.06})`,
                  zIndex: 3 - index,
                }}
              >
                {isImageMedia(item) && item.url ? (
                  <VaultImage media={item} className="h-full w-full object-cover" width={96} sizes="64px" />
                ) : isVideoMedia(item) && item.url ? (
                  <VaultVideoThumb media={item} className="h-full w-full object-cover" width={96} />
                ) : null}
              </div>
            );
          })}
          {dragPreview.ids.length > 1 && (
            <span className="absolute -right-2 -top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-vault-accent px-1 text-[10px] font-semibold text-vault-bg shadow">
              {dragPreview.ids.length}
            </span>
          )}
        </div>
      )}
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
  isDragging: boolean;
  showShareCheckboxes: boolean;
  onActivate: (item: MediaItem, index: number, event?: React.MouseEvent | React.KeyboardEvent) => void;
  onLongPress: () => void;
  onToggleStar: (id: string) => void;
  onPointerDragStart: (event: React.PointerEvent, id: string) => void;
}

function SelectionBadge({
  selected,
  onPointerDragStart,
  mediaId,
}: {
  selected: boolean;
  onPointerDragStart?: (event: React.PointerEvent, id: string) => void;
  mediaId?: string;
}) {
  if (selected && onPointerDragStart && mediaId) {
    return (
      <button
        type="button"
        data-selection-drag-handle
        aria-label="Drag selected media"
        onPointerDown={(event) => {
          event.stopPropagation();
          onPointerDragStart(event, mediaId);
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        className="absolute left-2 top-2 z-10 flex h-7 w-7 touch-none items-center justify-center rounded-full border border-white/30 bg-black/65 text-white shadow backdrop-blur-md"
      >
        <GripVertical size={13} />
      </button>
    );
  }
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
        selected
          ? 'border-white/30 bg-black/55 text-white shadow-inner backdrop-blur-md'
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
  isDragging,
  selectMode,
  showShareCheckboxes,
  onActivate,
  onLongPress,
  onToggleStar,
  onPointerDragStart,
}: TileProps) {
  const { longPressHandlers, onClick, onKeyDown } = useLongPress({
    onLongPress,
    onActivate: (event) => onActivate(item, index, event),
    disabled: showShareCheckboxes || selectMode,
  });
  const selected = isSelected || isSelectedForShare;
  const aspectRatio =
    item.width && item.height && item.width > 0 && item.height > 0
      ? `${item.width} / ${item.height}`
      : '1 / 1';
  const rawPhotoFormat = item.format || item.name.split('.').pop() || '';
  const photoFormat = rawPhotoFormat.toLowerCase();
  const photoBadge =
    rawPhotoFormat === item.name
      ? 'IMAGE'
      : photoFormat === 'jpeg' || photoFormat === 'jpg'
        ? 'JPG'
        : photoFormat.toUpperCase() || 'IMAGE';

  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={item.name}
      tabIndex={0}
      data-media-id={item.id}
      {...longPressHandlers}
      onPointerDown={(event) => {
        longPressHandlers.onPointerDown(event);
      }}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={`media-surface group relative mb-3 break-inside-avoid cursor-pointer select-none overflow-hidden rounded-[14px] outline-none transition-all ${
        selected ? 'ring-2 ring-inset ring-vault-accent' : 'ring-1 ring-inset ring-transparent'
      } ${isDragging ? 'scale-90 opacity-50' : ''}`}
      style={{ touchAction: 'pan-y' }}
    >
      <div className="relative overflow-hidden rounded-[14px] bg-vault-elevated" style={{ aspectRatio }}>
        {isImageMedia(item) && item.url ? (
          <VaultImage
            media={item}
            className="h-full w-full object-cover"
            priority={index < 6}
            width={480}
            crop="limit"
          />
        ) : isVideoMedia(item) && item.url ? (
          <>
            <VaultVideoThumb
              media={item}
              className="h-full w-full object-cover"
              width={480}
              height={
                item.width && item.height && item.width > 0
                  ? Math.max(1, Math.round((480 * item.height) / item.width))
                  : 480
              }
            />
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
          <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/70 px-2 py-1 font-mono text-[10px] text-white">
            {item.duration}
          </span>
        )}

        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/65 px-2 py-1 text-[9px] font-medium tracking-wide text-white">
          {item.type === 'video' ? 'VIDEO' : photoBadge}
        </span>

        <button
          onClick={(event) => {
            event.stopPropagation();
            onToggleStar(item.id);
          }}
          aria-label={item.starred ? 'Remove star' : 'Add star'}
          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <Star size={16} className={item.starred ? 'fill-white text-white' : 'text-white/70'} />
        </button>

        {(showShareCheckboxes || selectMode) && (
          <SelectionBadge
            selected={selected}
            onPointerDragStart={onPointerDragStart}
            mediaId={item.id}
          />
        )}

        {isShared && !showShareCheckboxes && (
          <span           className="pointer-events-none absolute right-12 top-2 rounded-md bg-black/65 px-2 py-1 text-[9px] font-medium text-white">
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
  isDragging,
  selectMode,
  showShareCheckboxes,
  onActivate,
  onLongPress,
  onToggleStar,
  onPointerDragStart,
}: TileProps) {
  const { longPressHandlers, onClick, onKeyDown } = useLongPress({
    onLongPress,
    onActivate: (event) => onActivate(item, index, event),
    disabled: showShareCheckboxes || selectMode,
  });
  const selected = isSelected || isSelectedForShare;

  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={item.name}
      tabIndex={0}
      data-media-id={item.id}
      {...longPressHandlers}
      onPointerDown={(event) => {
        longPressHandlers.onPointerDown(event);
      }}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={`media-surface flex min-h-14 cursor-pointer select-none items-center gap-3 border-b border-vault-border/40 px-2 py-2 transition-all outline-none hover:bg-vault-elevated ${
        selected ? 'bg-vault-accent/10 ring-2 ring-inset ring-vault-accent' : ''
      } ${isDragging ? 'scale-95 opacity-50' : ''}`}
      style={{ touchAction: 'pan-y' }}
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
        {(isSelectedForShare || isSelected) && (
          <SelectionBadge
            selected={isSelected}
            onPointerDragStart={onPointerDragStart}
            mediaId={item.id}
          />
        )}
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
