import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  BellRing,
  ChevronDown,
  Download,
  Fingerprint,
  Globe2,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Monitor,
  RefreshCw,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import { format, formatDistanceToNow, isToday, isYesterday } from 'date-fns';
import { api, type ActivityCategory, type ActivityLogEntry, type ActivityStatus } from '@/lib/api';
import { getDeviceId } from '@/lib/deviceInfo';
import { useToast } from './Toast';

const CATEGORY_TABS: Array<{ key: ActivityCategory | 'all'; label: string }> = [
  { key: 'all', label: 'All activity' },
  { key: 'security', label: 'Security' },
  { key: 'share', label: 'Sharing' },
  { key: 'media', label: 'Media' },
  { key: 'settings', label: 'Settings' },
  { key: 'vault', label: 'Vault' },
];

const STATUS_OPTIONS: Array<{ key: ActivityStatus | 'all'; label: string }> = [
  { key: 'all', label: 'All statuses' },
  { key: 'success', label: 'Successful' },
  { key: 'failed', label: 'Failed' },
  { key: 'warning', label: 'Warnings' },
];

const STATUS_STYLES: Record<ActivityStatus, string> = {
  success: 'border-vault-success/25 bg-vault-success/10 text-vault-success',
  failed: 'border-vault-danger/25 bg-vault-danger/10 text-vault-danger',
  warning: 'border-vault-warning/25 bg-vault-warning/10 text-vault-warning',
};

function formatFullDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  return format(date, "EEE, MMM d, yyyy '·' h:mm:ss a");
}

function formatRelative(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return formatDistanceToNow(date, { addSuffix: true });
}

function dayKey(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return format(date, 'yyyy-MM-dd');
}

function dayLabel(key: string): string {
  const date = new Date(`${key}T00:00:00`);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'EEEE, MMMM d, yyyy');
}

function actionIcon(action: string) {
  if (action.startsWith('login') || action.includes('recovery') || action.includes('biometric') || action === 'password_changed') {
    return <ShieldCheck size={16} />;
  }
  if (action === 'vault_locked') return <Lock size={16} />;
  if (action === 'vault_exported') return <Download size={16} />;
  if (action.startsWith('share')) return <Share2 size={16} />;
  if (action === 'media_uploaded') return <Upload size={16} />;
  if (action.startsWith('media_')) return <Trash2 size={16} />;
  if (action === 'vault_created' || action === 'vault_destroyed') return <Archive size={16} />;
  if (action.startsWith('settings')) return <Settings size={16} />;
  return <Activity size={16} />;
}

function formatLocation(log: ActivityLogEntry): string {
  const parts = [log.location?.city, log.location?.region, log.location?.country].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Location unavailable';
}

function formatDevice(log: ActivityLogEntry): string {
  const browser = [log.device?.browser, log.device?.browserVersion].filter(Boolean).join(' ');
  const parts = [browser, log.device?.os].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Unknown device';
}

function humanizeKey(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (character) => character.toUpperCase());
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    return value.length ? value.map(displayValue).join(', ') : '—';
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '—';
    }
  }
  return String(value);
}

function DetailRow({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 py-2">
      <div className="mt-0.5 flex-shrink-0 text-vault-muted">{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-[9px] font-medium uppercase tracking-wider text-vault-muted">{label}</p>
        <div className="mt-0.5 text-[11px] leading-relaxed text-vault-text">{children}</div>
      </div>
    </div>
  );
}

export function VaultLogsView({
  vaultId,
  vaultName,
  onBack,
  initialCategory = 'all',
}: {
  vaultId: string;
  vaultName: string;
  onBack: () => void;
  initialCategory?: ActivityCategory | 'all';
}) {
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [summary, setSummary] = useState<{
    total: number;
    security: number;
    failed: number;
    devices: number;
    lastLoginAt: string | null;
  } | null>(null);
  const [pagination, setPagination] = useState<{ page: number; hasMore: boolean; total: number } | null>(null);
  const [category, setCategory] = useState<ActivityCategory | 'all'>(initialCategory);
  const [status, setStatus] = useState<ActivityStatus | 'all'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const { showToast } = useToast();
  const [currentDeviceId] = useState(getDeviceId);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
      setError('');
      setLoading(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const firstPage = page === 1;

    api.getActivityLogs(vaultId, {
      page,
      limit: 25,
      category,
      status,
      search,
    })
      .then((response) => {
        if (cancelled) return;
        setLogs((current) => (firstPage ? response.logs : [...current, ...response.logs]));
        setPagination(response.pagination);
        setSummary(response.summary);
      })
      .catch((fetchError) => {
        if (cancelled) return;
        setError(fetchError instanceof Error ? fetchError.message : 'Could not load activity logs');
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setLoadingMore(false);
      });

    return () => {
      cancelled = true;
    };
  }, [vaultId, page, category, status, search, refreshKey]);

  const groups = useMemo(() => {
    const buckets = new Map<string, ActivityLogEntry[]>();
    logs.forEach((log) => {
      const key = dayKey(log.createdAt);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(log);
      else buckets.set(key, [log]);
    });
    return Array.from(buckets.entries());
  }, [logs]);

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const refresh = () => {
    setPage(1);
    setRefreshKey((value) => value + 1);
    setError('');
    setLoading(true);
    showToast('success', 'Activity logs refreshed');
  };

  const resetFilters = () => {
    setCategory('all');
    setStatus('all');
    setSearchInput('');
    setSearch('');
    setPage(1);
    setError('');
    setLoading(true);
  };

  const changeCategory = (next: ActivityCategory | 'all') => {
    setCategory(next);
    setPage(1);
    setError('');
    setLoading(true);
  };

  const changeStatus = (next: ActivityStatus | 'all') => {
    setStatus(next);
    setPage(1);
    setError('');
    setLoading(true);
  };

  const loadMore = () => {
    setError('');
    setLoadingMore(true);
    setPage((current) => current + 1);
  };

  const activeFilters = category !== 'all' || status !== 'all' || Boolean(search);

  return (
    <div className="flex h-dvh-app flex-col bg-vault-bg">
      <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
        <button
          onClick={onBack}
          aria-label="Back to vault settings"
          className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-vault-text">Activity logs</p>
          <p className="truncate text-[10px] text-vault-muted">{vaultName}</p>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          title="Refresh logs"
          className="flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:bg-vault-elevated hover:text-vault-text disabled:opacity-40"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-5 px-page pb-16 pt-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="border border-vault-border bg-vault-surface p-3">
              <p className="text-[9px] font-medium uppercase tracking-wider text-vault-muted">Events</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-vault-text">{summary?.total ?? 0}</p>
            </div>
            <div className="border border-vault-border bg-vault-surface p-3">
              <p className="text-[9px] font-medium uppercase tracking-wider text-vault-muted">Security</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-vault-text">{summary?.security ?? 0}</p>
            </div>
            <div className="border border-vault-border bg-vault-surface p-3">
              <p className="text-[9px] font-medium uppercase tracking-wider text-vault-muted">Failed</p>
              <p className={`mt-1 text-xl font-semibold tabular-nums ${(summary?.failed ?? 0) > 0 ? 'text-vault-danger' : 'text-vault-text'}`}>
                {summary?.failed ?? 0}
              </p>
            </div>
            <div className="border border-vault-border bg-vault-surface p-3">
              <p className="text-[9px] font-medium uppercase tracking-wider text-vault-muted">Devices</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-vault-text">{summary?.devices ?? 0}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2 border border-vault-border bg-vault-surface p-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted" />
              <input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search actions, devices, locations, IP…"
                className="min-h-11 w-full border border-vault-border bg-vault-bg py-2 pl-8 pr-3 text-xs text-vault-text outline-none transition-colors placeholder:text-vault-muted/50 focus:border-vault-muted"
              />
            </div>
            <select
              value={status}
              onChange={(event) => changeStatus(event.target.value as ActivityStatus | 'all')}
              className="min-h-11 border border-vault-border bg-vault-bg px-3 py-2 text-xs text-vault-text outline-none focus:border-vault-muted"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>{option.label}</option>
              ))}
            </select>
            {activeFilters && (
              <button
                onClick={resetFilters}
                className="min-h-11 border border-vault-border px-3 py-2 text-[10px] text-vault-muted transition-colors hover:bg-vault-elevated hover:text-vault-text"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex gap-1 overflow-x-auto pb-1 no-scrollbar">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => changeCategory(tab.key)}
                className={`min-h-11 whitespace-nowrap border px-3 py-2 text-[10px] font-medium transition-colors ${
                  category === tab.key
                    ? 'border-vault-text bg-vault-text text-vault-bg'
                    : 'border-vault-border text-vault-muted hover:border-vault-muted hover:text-vault-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {summary?.lastLoginAt && (
            <div className="flex items-center gap-2 border border-vault-border bg-vault-surface px-3 py-2">
              <BellRing size={14} className="flex-shrink-0 text-vault-muted" />
              <p className="text-[10px] text-vault-muted">
                Last successful sign-in{' '}
                <span className="text-vault-text">{formatRelative(summary.lastLoginAt)}</span>
                <span className="hidden sm:inline"> · {formatFullDate(summary.lastLoginAt)}</span>
              </p>
            </div>
          )}

          {error && (
            <div className="flex items-center justify-between gap-3 border border-vault-danger/30 bg-vault-danger/5 p-3">
              <p className="text-xs text-vault-danger">{error}</p>
              <button
                onClick={refresh}
                className="min-h-11 flex-shrink-0 border border-vault-danger/30 px-3 py-2 text-[10px] text-vault-danger transition-colors hover:bg-vault-danger/10"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((item) => (
                <div key={item} className="border border-vault-border bg-vault-surface p-3">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 animate-pulse bg-vault-elevated" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/3 animate-pulse bg-vault-elevated" />
                      <div className="h-2.5 w-1/3 animate-pulse bg-vault-elevated" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center border border-dashed border-vault-border px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center bg-vault-elevated text-vault-muted">
                <Activity size={22} />
              </div>
              <p className="mt-4 text-sm font-medium text-vault-text">
                {activeFilters ? 'No matching activity' : 'No activity recorded yet'}
              </p>
              <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-vault-muted">
                {activeFilters
                  ? 'Try clearing the filters or searching for a different term.'
                  : 'Sign-ins, device changes, sharing updates, uploads, and deletions will appear here.'}
              </p>
              {activeFilters && (
                <button
                  onClick={resetFilters}
                  className="mt-4 border border-vault-border px-3 py-2 text-[10px] text-vault-text transition-colors hover:bg-vault-elevated"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {groups.map(([key, entries]) => (
                <div key={key}>
                  <div className="sticky top-0 z-10 -mx-1 mb-2 flex items-center gap-2 bg-vault-bg/95 px-1 py-2 backdrop-blur">
                    <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-vault-muted">
                      {dayLabel(key)}
                    </span>
                    <span className="h-px flex-1 bg-vault-border" />
                    <span className="text-[9px] text-vault-muted">{entries.length}</span>
                  </div>

                  <div className="space-y-2">
                    {entries.map((log) => {
                      const isOpen = expanded.has(log.id);
                      const isCurrentDevice = Boolean(
                        log.device?.deviceId && log.device.deviceId === currentDeviceId,
                      );
                      const detailEntries = Object.entries(log.details || {}).filter(
                        ([, value]) => value !== null && value !== undefined && value !== '',
                      );

                      return (
                        <div key={log.id} className="border border-vault-border bg-vault-surface">
                          <button
                            onClick={() => toggleExpanded(log.id)}
                            aria-expanded={isOpen}
                            className="flex w-full items-start gap-3 p-3 text-left transition-colors hover:bg-vault-elevated/60"
                          >
                            <div className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center border ${
                              log.status === 'failed'
                                ? 'border-vault-danger/25 bg-vault-danger/10 text-vault-danger'
                                : log.status === 'warning'
                                  ? 'border-vault-warning/25 bg-vault-warning/10 text-vault-warning'
                                  : 'border-vault-border bg-vault-elevated text-vault-text'
                            }`}>
                              {actionIcon(log.action)}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-medium leading-snug text-vault-text">{log.summary}</p>
                                <span className={`flex-shrink-0 border px-2 py-1 text-[9px] font-medium uppercase tracking-wide ${STATUS_STYLES[log.status]}`}>
                                  {log.status}
                                </span>
                              </div>

                              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-vault-muted">
                                <span className="inline-flex items-center gap-1">
                                  <Activity size={10} />
                                  {log.category}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Globe2 size={10} />
                                  {formatLocation(log)}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  {log.device?.type === 'mobile' || log.device?.type === 'tablet'
                                    ? <Smartphone size={10} />
                                    : <Monitor size={10} />}
                                  {formatDevice(log)}
                                </span>
                                <span title={formatFullDate(log.createdAt)}>
                                  {formatRelative(log.createdAt)}
                                </span>
                              </div>
                            </div>

                            <ChevronDown
                              size={15}
                              className={`mt-1 flex-shrink-0 text-vault-muted transition-transform ${isOpen ? 'rotate-180' : ''}`}
                            />
                          </button>

                          {isOpen && (
                            <div className="animate-in fade-in slide-in-from-top-1 border-t border-vault-border bg-vault-bg/40 px-3 py-2 duration-150">
                              <div className="grid gap-x-6 sm:grid-cols-2">
                                <DetailRow icon={<UserRound size={13} />} label="Who">
                                  <p className="font-medium">{log.actor?.name || 'Vault owner'}</p>
                                  <p className="text-[10px] text-vault-muted">
                                    {log.actor?.type === 'shared-link'
                                      ? 'Public link visitor'
                                      : log.actor?.type === 'device'
                                        ? 'Registered device'
                                        : log.actor?.type === 'unknown'
                                          ? 'Unrecognised visitor'
                                          : 'Vault owner'}
                                  </p>
                                </DetailRow>

                                <DetailRow icon={<MapPin size={13} />} label="Where">
                                  <p className="font-medium">{formatLocation(log)}</p>
                                  <p className="font-mono text-[10px] text-vault-muted">{log.ip || 'IP unavailable'}</p>
                                </DetailRow>

                                <DetailRow icon={<Monitor size={13} />} label="Device">
                                  <p className="font-medium">{log.device?.name || 'Unknown device'}</p>
                                  <p className="text-[10px] text-vault-muted">{formatDevice(log)}</p>
                                  {isCurrentDevice && (
                                    <span className="mt-1 inline-block border border-vault-accent/25 bg-vault-accent/10 px-2 py-1 text-[9px] text-vault-text">
                                      This device
                                    </span>
                                  )}
                                </DetailRow>

                                <DetailRow icon={<Activity size={13} />} label="When">
                                  <p className="font-medium">{formatFullDate(log.createdAt)}</p>
                                  <p className="text-[10px] text-vault-muted">
                                    {formatRelative(log.createdAt)}
                                    {log.device?.timezone ? ` · ${log.device.timezone}` : ''}
                                  </p>
                                </DetailRow>

                                {(log.device?.screen || log.device?.language || log.device?.platform) && (
                                  <DetailRow icon={<Smartphone size={13} />} label="Browser context">
                                    <p className="text-[10px] text-vault-muted">
                                      {[
                                        log.device?.screen ? `Screen ${log.device.screen}` : null,
                                        log.device?.language ? `Language ${log.device.language}` : null,
                                        log.device?.platform ? `Platform ${log.device.platform}` : null,
                                      ].filter(Boolean).join(' · ')}
                                    </p>
                                  </DetailRow>
                                )}

                                <DetailRow icon={<KeyRound size={13} />} label="Action">
                                  <code className="break-all text-[10px] text-vault-muted">{log.action}</code>
                                </DetailRow>
                              </div>

                              {detailEntries.length > 0 && (
                                <div className="mt-1 border-t border-vault-border pt-2">
                                  <p className="mb-2 text-[9px] font-medium uppercase tracking-wider text-vault-muted">
                                    Additional data
                                  </p>
                                  <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                                    {detailEntries.slice(0, 12).map(([dataKey, value]) => (
                                      <div key={dataKey} className="flex items-baseline justify-between gap-3 border-b border-vault-border/40 py-1">
                                        <dt className="text-[10px] text-vault-muted">{humanizeKey(dataKey)}</dt>
                                        <dd className="max-w-[60%] truncate text-right text-[10px] font-medium text-vault-text" title={displayValue(value)}>
                                          {displayValue(value)}
                                        </dd>
                                      </div>
                                    ))}
                                  </dl>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {pagination?.hasMore && (
                <button
                  onClick={loadMore}
                  disabled={loadingMore}
                  className="flex min-h-11 w-full items-center justify-center gap-2 border border-vault-border py-3 text-xs text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
                >
                  {loadingMore && <Loader2 size={13} className="animate-spin" />}
                  {loadingMore ? 'Loading…' : 'Load older activity'}
                </button>
              )}
            </div>
          )}

          <p className="flex items-start gap-2 px-1 text-[9px] leading-relaxed text-vault-muted">
            <Fingerprint size={12} className="mt-0.5 flex-shrink-0" />
            Logs include device and approximate network information. Entries are kept for up to 180 days
            and are only visible to someone who can unlock this vault.
          </p>
        </div>
      </div>
    </div>
  );
}
