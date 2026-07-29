import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-vault-elevated", className)}
      {...props}
    />
  );
}

export function VaultCardSkeleton() {
  return (
    <button className="w-full flex items-center gap-3 px-4 py-3.5 border-b border-vault-border">
      <Skeleton className="w-10 h-10 rounded-lg" />
      <div className="flex-1 min-w-0 space-y-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
      </div>
      <Skeleton className="w-4 h-4" />
    </button>
  );
}

export function VaultGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="px-2 py-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-0.5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="group relative cursor-pointer overflow-hidden aspect-square bg-vault-elevated">
          <Skeleton className="w-full h-full" />
        </div>
      ))}
    </div>
  );
}

export function VaultListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3 border-b border-vault-border/40">
          <Skeleton className="w-10 h-10 rounded-lg flex-shrink-0" />
          <div className="flex-1 min-w-0 space-y-1">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MediaPreviewSkeleton() {
  return (
    <div className="w-full h-full flex items-center justify-center bg-vault-bg">
      <Skeleton className="w-3/4 h-3/4 max-w-4xl max-h-[80vh] rounded-lg" />
    </div>
  );
}

export function UploadSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2.5 border border-vault-border">
          <Skeleton className="w-9 h-9 rounded-lg flex-shrink-0" />
          <div className="flex-1 min-w-0 space-y-1">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-1.5 w-1/3" />
            <Skeleton className="h-0.5 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="flex-1 overflow-y-auto px-4 pt-6 pb-8">
      <div className="max-w-sm mx-auto space-y-5">
        <div className="space-y-1.5">
          <Skeleton className="h-3 w-1/4" />
          <Skeleton className="h-10 w-full" />
        </div>
        <Skeleton className="h-12 w-full" />
        <div className="pt-4 border-t border-vault-border space-y-3">
          <Skeleton className="h-10 w-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ShareSkeleton() {
  return (
    <div className="flex-1 overflow-y-auto px-4 pt-6 pb-8">
      <div className="max-w-sm mx-auto space-y-8">
        <section className="space-y-4">
          <Skeleton className="h-3 w-1/4" />
          <div className="p-4 bg-vault-elevated/50 border border-vault-border space-y-4">
            <div className="space-y-1">
              <Skeleton className="h-2 w-1/6" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="space-y-1">
              <Skeleton className="h-2 w-1/6" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        </section>
        <section className="space-y-6 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-1/4" />
            <Skeleton className="h-7 w-20" />
          </div>
          <div className="p-4 bg-vault-elevated/50 border border-vault-border space-y-4">
            <div className="space-y-1">
              <Skeleton className="h-2 w-1/3" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-1/2 flex-1" />
              <Skeleton className="w-8 h-8" />
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Skeleton className="w-8 h-8" />
                <Skeleton className="h-10 w-1/3" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="w-8 h-8" />
                <Skeleton className="h-10 w-1/3" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 h-14 border-b border-vault-border">
        <Skeleton className="w-20 h-5" />
        <div className="flex items-center gap-1">
          <Skeleton className="w-9 h-9 rounded-lg" />
          <Skeleton className="w-9 h-9 rounded-lg" />
          <Skeleton className="w-9 h-9 rounded-lg" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="flex flex-col items-center justify-center py-24 px-6 text-center">
          <Skeleton className="w-10 h-10 rounded-full mb-4" />
          <Skeleton className="w-32 h-5 mb-4 mx-auto" />
          <Skeleton className="w-40 h-10 mx-auto" />
        </div>
      </div>
    </div>
  );
}

export function CreateVaultSkeleton() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-4 h-14 border-b border-vault-border">
        <Skeleton className="w-9 h-9 rounded-lg" />
        <Skeleton className="w-24 h-5" />
      </div>
      <div className="flex-1 overflow-y-auto px-4 pt-6 pb-8">
        <div className="max-w-sm mx-auto space-y-5">
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-1/4" />
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-1/4" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-1/4" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-12 w-full mt-2" />
        </div>
      </div>
    </div>
  );
}

export function AccessVaultSkeleton() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-4 h-14 border-b border-vault-border">
        <Skeleton className="w-9 h-9 rounded-lg" />
        <Skeleton className="w-24 h-5 flex-1" />
        <Skeleton className="w-20 h-6" />
      </div>
      <div className="flex-1 overflow-y-auto px-4 pt-8">
        <div className="max-w-sm mx-auto space-y-5">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-10 w-full" />
            </div>
            <Skeleton className="h-12 w-full" />
          </div>
          <div className="pt-6 border-t border-vault-border space-y-1">
            <Skeleton className="h-3 w-1/4" />
            <div className="space-y-1">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SharedVaultSkeleton() {
  return (
    <div className="flex flex-col h-screen bg-vault-bg">
      <div className="flex-shrink-0 border-b border-vault-border">
        <div className="flex items-center gap-3 px-4 h-14">
          <div className="flex-1 min-w-0">
            <Skeleton className="w-32 h-5 mb-1" />
            <Skeleton className="w-24 h-2" />
          </div>
          <div className="flex items-center gap-1">
            <Skeleton className="w-9 h-9 rounded-lg" />
            <Skeleton className="w-9 h-9 rounded-lg" />
            <Skeleton className="w-9 h-9 rounded-lg" />
          </div>
        </div>
        <div className="px-4 py-3 bg-vault-elevated/30">
          <Skeleton className="w-full h-8" />
        </div>
        <div className="flex items-center gap-6 px-4 h-11 overflow-x-auto">
          <Skeleton className="w-16 h-4 flex-shrink-0" />
          <Skeleton className="w-16 h-4 flex-shrink-0" />
          <Skeleton className="w-20 h-4 flex-shrink-0" />
          <Skeleton className="w-20 h-4 flex-shrink-0" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <VaultGridSkeleton count={12} />
      </div>
    </div>
  );
}