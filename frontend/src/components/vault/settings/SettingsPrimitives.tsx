import type { ReactNode } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';

export interface SettingsCategory {
  id: string;
  label: string;
  summary?: string;
  icon: ReactNode;
  danger?: boolean;
}

export function SettingsSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative" role="search">
      <Search
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-vault-muted"
        aria-hidden
      />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search settings"
        aria-label="Search settings"
        className="min-h-11 w-full border border-vault-border bg-vault-surface py-2 pl-10 pr-10 text-sm text-vault-text placeholder:text-vault-muted/60 transition-colors focus:border-vault-muted focus:outline-none"
      />
      {value && (
        <button
          onClick={() => onChange('')}
          aria-label="Clear settings search"
          className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function SettingsCategoryRow({
  category,
  active,
  onClick,
}: {
  category: SettingsCategory;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
        active ? 'bg-vault-elevated' : 'hover:bg-vault-elevated/60'
      }`}
    >
      <span
        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center ${
          category.danger ? 'text-vault-danger' : 'text-vault-muted'
        }`}
        aria-hidden
      >
        {category.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block text-sm font-medium ${
            category.danger ? 'text-vault-danger' : 'text-vault-text'
          }`}
        >
          {category.label}
        </span>
        {category.summary && (
          <span className="mt-1 block truncate text-xs text-vault-muted">{category.summary}</span>
        )}
      </span>
      <ChevronRight size={16} className="flex-shrink-0 text-vault-muted" aria-hidden />
    </button>
  );
}

export function SettingsGroup({
  title,
  description,
  children,
  danger,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <section className="space-y-2">
      {(title || description) && (
        <header className="px-1">
          {title && (
            <h2
              className={`text-xs font-semibold uppercase tracking-wider ${
                danger ? 'text-vault-danger' : 'text-vault-muted'
              }`}
            >
              {title}
            </h2>
          )}
          {description && (
            <p className="mt-1 text-xs leading-relaxed text-vault-muted">{description}</p>
          )}
        </header>
      )}
      <div
        className={`divide-y divide-vault-border overflow-hidden border bg-vault-surface ${
          danger ? 'border-vault-danger/25' : 'border-vault-border'
        }`}
      >
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  icon,
  title,
  summary,
  onClick,
  trailing,
  destructive,
  anchor,
  align = 'center',
}: {
  icon?: ReactNode;
  title: string;
  summary?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  destructive?: boolean;
  anchor?: string;
  align?: 'center' | 'start';
}) {
  const content = (
    <>
      {icon && (
        <span
          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center ${
            destructive ? 'text-vault-danger' : 'text-vault-muted'
          }`}
          aria-hidden
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={`block text-sm ${destructive ? 'font-medium text-vault-danger' : 'text-vault-text'}`}
        >
          {title}
        </span>
        {summary && (
          <span className="mt-1 block text-xs leading-relaxed text-vault-muted">{summary}</span>
        )}
      </span>
      {trailing ?? null}
      {onClick && !trailing && (
        <ChevronRight size={16} className="flex-shrink-0 text-vault-muted" aria-hidden />
      )}
    </>
  );

  const className = `flex min-h-14 w-full gap-3 px-4 py-3 text-left ${
    align === 'center' ? 'items-center' : 'items-start'
  } ${onClick ? 'transition-colors hover:bg-vault-elevated/60' : ''}`;

  if (onClick) {
    return (
      <button onClick={onClick} className={className} data-setting={anchor}>
        {content}
      </button>
    );
  }

  return (
    <div className={className} data-setting={anchor}>
      {content}
    </div>
  );
}

export function SettingsSubScreen({
  title,
  subtitle,
  onBack,
  showBack = true,
  children,
  actions,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  showBack?: boolean;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="settings-drill-in flex h-full min-h-0 flex-col bg-vault-bg">
      <header className="safe-top sticky top-0 z-30 flex-shrink-0 border-b border-vault-border bg-vault-bg/95 backdrop-blur">
        <div className="flex min-h-14 items-center gap-2 px-page">
          {showBack && (
            <button
              onClick={onBack}
              aria-label="Back to settings"
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated"
            >
              <ChevronRight size={20} className="rotate-180" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-vault-text">{title}</p>
            {subtitle && <p className="mt-0.5 truncate text-[10px] text-vault-muted">{subtitle}</p>}
          </div>
          {actions}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-3xl space-y-6 px-page pb-16 pt-6">{children}</div>
      </div>
    </div>
  );
}
