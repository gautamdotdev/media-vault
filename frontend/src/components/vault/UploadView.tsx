import { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Upload, X, Check, FileImage, FileVideo } from 'lucide-react';
import heic2any from 'heic2any';
import { getMaxUploadFileBytes } from '@/lib/api';
import { formatBytes } from '@/lib/upload/uploadEngine';
import type { UploadStage, UploadProgress } from '@/lib/upload/uploadEngine';
import { useOriginalQualityPreference } from '@/lib/upload/uploadPreferences';
import { UploadQualityToggle } from './UploadQualityToggle';
import { getFolderPath, type VaultFolder } from './types';

type FileUploadState = 'idle' | 'queued' | 'preparing' | 'uploading' | 'saving' | 'done' | 'error';

interface FileProgress {
  percent: number;
  bytesLoaded: number;
  bytesTotal: number;
  speed?: string;
  eta?: string;
  state: FileUploadState;
  errorMsg?: string;
}

export function VideoThumbPreview({ file }: { file: File }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'metadata';
    video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(1, video.duration * 0.1); });
    video.addEventListener('seeked', () => {
      try {
        const c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        const ctx = c.getContext('2d');
        ctx?.drawImage(video, 0, 0, 64, 64);
        setThumbUrl(c.toDataURL('image/jpeg', 0.7));
      } catch { /* ignore */ }
      URL.revokeObjectURL(url);
    });
    video.addEventListener('error', () => URL.revokeObjectURL(url));
    video.src = url;
    return () => URL.revokeObjectURL(url);
  }, []);
  if (!thumbUrl) return <FileVideo size={14} className="text-vault-muted" />;
  return <img src={thumbUrl} alt="" className="w-full h-full object-cover" />;
}

function ImageThumbPreview({ file }: { file: File }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, []);
  if (!thumbUrl) return <FileImage size={14} className="text-vault-muted" />;
  return <img src={thumbUrl} alt="" className="w-full h-full object-cover" />;
}

export function UploadView({ onClose, onUpload, initialFiles = [], folders = [], initialFolderId = null }: {
  onClose: () => void;
  onUpload: (
    files: File[],
    onProgress: (fileIndex: number, stage: UploadStage, progress: UploadProgress) => void,
    options?: { originalQuality?: boolean; folderId?: string | null },
  ) => Promise<{ failed: number }> | { failed: number } | void;
  initialFiles?: File[];
  folders?: VaultFolder[];
  initialFolderId?: string | null;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [fileProgress, setFileProgress] = useState<FileProgress[]>([]);
  const [dragging, setDragging] = useState(false);
  const [converting, setConverting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [originalQuality, setOriginalQuality] = useOriginalQualityPreference();
  const [folderId, setFolderId] = useState(initialFolderId ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (newFiles: FileList | null | File[]) => {
    if (!newFiles) return;
    const maxFileSize = getMaxUploadFileBytes();
    const selectedFiles = Array.isArray(newFiles) ? newFiles : Array.from(newFiles);
    const oversizedFiles = selectedFiles.filter((file) => file.size > maxFileSize);
    const array = selectedFiles.filter((file) => file.size <= maxFileSize);
    setUploadError(
      oversizedFiles.length
        ? `${oversizedFiles.length} file${oversizedFiles.length === 1 ? '' : 's'} exceed the ${formatBytes(maxFileSize)} per-file limit.`
        : null,
    );
    if (!array.length) return;
    setConverting(true);
    const processedFiles: File[] = [];

    for (const file of array) {
      const ext = file.name.split('.').pop()?.toLowerCase();
      const isHeic = ext === 'heic' || ext === 'heif';
      // Original quality uploads the HEIC bytes untouched; Cloudinary stores
      // and converts them on delivery. Otherwise decode at the highest quality
      // heic2any supports before the (separate) WebP optimization.
      if (isHeic && !originalQuality) {
        try {
          const blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
          const convertedBlob = Array.isArray(blob) ? blob[0] : blob;
          const newFile = new File([convertedBlob], file.name.replace(/\.(heic|heif)$/i, '.jpg'), { type: 'image/jpeg' });
          processedFiles.push(newFile);
        } catch (err) {
          console.error('HEIC conversion failed:', err);
          processedFiles.push(file);
        }
      } else {
        processedFiles.push(file);
      }
    }

    setFiles(prev => [...prev, ...processedFiles]);
    setConverting(false);
  };

  useEffect(() => {
    if (initialFiles.length > 0) void handleFiles(initialFiles);
  }, []);

  const handleUpload = async () => {
    if (!files.length) return;
    setUploading(true);
    setUploadError(null);

    const initProgress: FileProgress[] = files.map(() => ({
      percent: 0, bytesLoaded: 0, bytesTotal: 0,
      state: 'queued' as FileUploadState,
    }));
    setFileProgress(initProgress);

    try {
      const result = await onUpload(files, (fileIndex, stage, progress) => {
        setFileProgress(prev => {
          const next = [...prev];
          const entry = next[fileIndex];
          if (!entry) return prev;
          next[fileIndex] = {
            ...entry,
            percent: Math.max(entry.percent, progress.percentage),
            bytesLoaded: Math.max(entry.bytesLoaded, progress.loaded),
            bytesTotal: progress.total || entry.bytesTotal,
            speed: progress.speed,
            eta: progress.eta,
            state: stage === 'error' ? 'error' : stage === 'saved' ? 'done' : stage,
          };
          return next;
        });
      }, { originalQuality, folderId: folderId || null });
      const failed = result?.failed ?? 0;
      if (failed > 0) {
        setUploadError(`${failed} file${failed === 1 ? '' : 's'} failed. The successful uploads were saved.`);
        setFileProgress(prev => prev.map(p => p.state === 'done' ? p : { ...p, state: 'error' }));
        setUploading(false);
        return;
      }
      // Mark all as done
      setFileProgress(prev => prev.map(p => ({ ...p, percent: 100, state: 'done' })));
      setTimeout(() => onClose(), 500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      setUploadError(msg);
      setFileProgress(prev => prev.map(p => p.state === 'done' ? p : { ...p, state: 'error', errorMsg: msg }));
      setUploading(false);
    }
  };

  const globalPercent = fileProgress.length > 0
    ? Math.round(fileProgress.reduce((s, p) => s + p.percent, 0) / fileProgress.length)
    : 0;

  const activeProgress = fileProgress.filter(p => p.state === 'uploading' || p.state === 'saving');
  const aggregateSpeed = activeProgress.map(p => p.speed).filter(Boolean).join(' · ');
  const aggregateEta = activeProgress.map(p => p.eta).find(Boolean);

  return (
    <div className="flex flex-col h-dvh-app bg-vault-bg">
      <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
        <button onClick={onClose} disabled={uploading} className="flex h-11 w-11 items-center justify-center text-vault-text hover:bg-vault-elevated transition-colors disabled:opacity-40">
          <ArrowLeft size={20} />
        </button>
        <span className="text-sm font-medium text-vault-text flex-1">Upload</span>
        {uploading && (
          <span className="text-xs text-vault-muted font-mono">
            {globalPercent}%{aggregateSpeed ? ` · ${aggregateSpeed}` : ''}{aggregateEta ? ` · ${aggregateEta} left` : ''}
          </span>
        )}
      </div>

      {/* Global progress bar */}
      {uploading && (
        <div className="h-0.5 bg-vault-border">
          <div
            className="h-full bg-vault-accent transition-all duration-300"
            style={{ width: `${globalPercent}%` }}
          />
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-page pb-6 pt-6">
        {!uploading && (
          <>
            <UploadQualityToggle
              enabled={originalQuality}
              disabled={uploading}
              onChange={setOriginalQuality}
            />
            {folders.length > 0 && (
              <label className="mt-3 flex items-center gap-3 text-xs text-vault-muted">
                Save uploads to
                <select
                  value={folderId}
                  onChange={(event) => setFolderId(event.target.value)}
                  className="min-h-11 min-w-0 flex-1 border border-vault-border bg-vault-elevated px-3 text-sm text-vault-text"
                  aria-label="Upload folder"
                >
                  <option value="">Vault root</option>
                  {[...folders]
                    .sort((left, right) =>
                      getFolderPath(left, folders).localeCompare(getFolderPath(right, folders)),
                    )
                    .map((folder) => (
                    <option key={folder.folderId} value={folder.folderId}>
                      {getFolderPath(folder, folders)}
                    </option>
                    ))}
                </select>
              </label>
            )}
            <div
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={e => { e.preventDefault(); setDragging(false); void handleFiles(e.dataTransfer.files); }}
              onClick={() => inputRef.current?.click()}
              className={`mt-3 border border-dashed p-8 text-center cursor-pointer transition-colors ${dragging ? 'border-vault-text bg-vault-elevated' : 'border-vault-border hover:border-vault-muted'
                }`}
            >
              <Upload size={24} className="mx-auto text-vault-muted mb-3" />
              <p className="text-sm text-vault-text">Drop files here or click to browse</p>
              <p className="text-xs text-vault-muted mt-1">JPG, PNG, GIF, HEIC, MP4, MOV · {formatBytes(getMaxUploadFileBytes())} max per file</p>
              <input ref={inputRef} type="file" multiple accept="image/*,video/*,.heic,.heif" className="hidden" onChange={e => void handleFiles(e.target.files)} />
            </div>
          </>
        )}

        {files.length > 0 && (
          <div className="mt-4 space-y-2">
            {files.map((f, idx) => {
              const prog = fileProgress[idx];
              const state: FileUploadState = prog?.state ?? 'idle';
              const percent = prog?.percent ?? 0;
              const isImg = f.type.startsWith('image');
              const isVid = f.type.startsWith('video');

              return (
                <div key={`${f.name}-${idx}`} className={`flex min-h-14 items-center gap-3 border px-3 py-2 transition-colors ${state === 'error' ? 'border-vault-danger/30 bg-vault-danger/5' :
                  state === 'done' ? 'border-vault-success/20' :
                    'border-vault-border'
                  }`}>
                  {/* Thumbnail / type icon */}
                  <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center bg-vault-elevated flex items-center justify-center flex-shrink-0 overflow-hidden">
                    {isImg ? <ImageThumbPreview file={f} /> : isVid ? <VideoThumbPreview file={f} /> : <FileImage size={14} className="text-vault-muted" />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-vault-text truncate">{f.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {state === 'idle' && (
                        <p className="text-[10px] text-vault-muted">{formatBytes(f.size)}</p>
                      )}
                      {(state === 'queued' || state === 'preparing') && (
                        <p className="text-[10px] text-vault-muted font-mono">
                          {state === 'queued' ? 'Queued' : 'Preparing…'} · {formatBytes(f.size)}
                        </p>
                      )}
                      {(state === 'uploading' || state === 'saving') && (
                        <p className="text-[10px] text-vault-muted font-mono">
                          {state === 'saving'
                            ? 'Saving…'
                            : `${formatBytes(prog.bytesLoaded)} / ${formatBytes(prog.bytesTotal || f.size)}${prog.speed ? ` · ${prog.speed}` : ''}${prog.eta ? ` · ${prog.eta} left` : ''}`}
                        </p>
                      )}
                      {state === 'done' && (
                        <p className="text-[10px] text-vault-muted">{formatBytes(f.size)} · saved</p>
                      )}
                      {state === 'error' && (
                        <p className="text-[10px] text-vault-danger truncate">{prog.errorMsg || 'Failed'}</p>
                      )}
                    </div>
                    {(state === 'uploading' || state === 'queued' || state === 'preparing' || state === 'saving') && (
                      <div className="mt-1.5 h-0.5 bg-vault-border overflow-hidden">
                        <div
                          className="h-full bg-vault-accent transition-all duration-200"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    )}
                    {state === 'done' && (
                      <div className="mt-1.5 h-0.5 bg-vault-success/30">
                        <div className="h-full bg-vault-success w-full" />
                      </div>
                    )}
                  </div>

                  {/* State icon */}
                  <div className="w-7 h-7 flex items-center justify-center flex-shrink-0">
                    {state === 'idle' && (
                      <button
                        onClick={e => { e.stopPropagation(); setFiles(prev => prev.filter((_, i) => i !== idx)); }}
                        className="w-full h-full flex items-center justify-center text-vault-muted hover:text-vault-text transition-colors"
                      >
                        <X size={14} />
                      </button>
                    )}
                    {(state === 'uploading' || state === 'queued' || state === 'preparing' || state === 'saving') && (
                      <div className="w-4 h-4 border-2 border-vault-accent border-t-transparent rounded-full animate-spin" />
                    )}
                    {state === 'done' && <Check size={14} className="text-vault-success" />}
                    {state === 'error' && (
                      <button
                        onClick={() => {
                          setFileProgress(prev => { const n = [...prev]; if (n[idx]) n[idx] = { ...n[idx], state: 'idle', percent: 0 }; return n; });
                        }}
                        className="text-vault-danger hover:opacity-70 transition-opacity"
                        title="Retry"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {uploadError && !uploading && (
          <p className="mt-3 text-xs text-vault-danger text-center">{uploadError}</p>
        )}

        <div className="mt-auto pt-5 flex gap-2">
          <button onClick={onClose} disabled={uploading} className="min-h-11 flex-1 border border-vault-border px-4 py-2 text-sm text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-30">
            Cancel
          </button>
          <button
            onClick={handleUpload}
            disabled={files.length === 0 || uploading || converting}
            className="min-h-11 flex-1 bg-vault-accent px-4 py-2 text-sm font-medium text-vault-bg transition-opacity hover:opacity-90 disabled:opacity-30"
          >
            {converting ? 'Converting...' : uploading ? `Uploading ${globalPercent}%` : `Upload ${files.length} file${files.length !== 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
