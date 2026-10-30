interface UploadQualityToggleProps {
  enabled: boolean;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}

/**
 * Opt out of client-side image optimization for a single upload batch.
 * The preference itself is remembered by `useOriginalQualityPreference`.
 */
export function UploadQualityToggle({ enabled, disabled, onChange }: UploadQualityToggleProps) {
  return (
    <div
      className={`flex items-start gap-3 border px-3 py-2.5 transition-colors ${
        enabled ? "border-vault-accent/50 bg-vault-accent/5" : "border-vault-border"
      }`}
    >
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Upload original quality"
        disabled={disabled}
        onClick={() => onChange(!enabled)}
        className={`relative mt-0.5 h-5 w-9 flex-shrink-0 border transition-colors disabled:opacity-40 ${
          enabled ? "border-vault-accent bg-vault-accent" : "border-vault-muted bg-transparent"
        }`}
      >
        <span
          className={`absolute top-0.5 h-3 w-3 transition-all ${
            enabled ? "left-[18px] bg-vault-bg" : "left-0.5 bg-vault-muted"
          }`}
        />
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(!enabled)}
        className="min-w-0 flex-1 text-left disabled:opacity-40"
      >
        <span className="block text-xs font-medium text-vault-text">Original quality</span>
        <span className="mt-0.5 block text-[10px] leading-relaxed text-vault-muted">
          {enabled
            ? "Files upload exactly as they are: full resolution, original format, no compression. Uploads are slower and use more storage."
            : "Fast uploads. Photos are optimized to WebP at high quality; very large images are capped at 4096px. Turn on to keep every pixel and the original format."}
        </span>
      </button>
    </div>
  );
}
