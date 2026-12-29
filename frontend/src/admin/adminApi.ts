import type {
  ArchiveAccess,
  ArchiveGrant,
  ArchiveRequest,
  ArchivedMediaItem,
  UploadJob,
} from "@/lib/api";
import type { Vault } from "@/components/vault/types";
import { fetchApi } from "@/lib/api";
import { getDeviceHeaders } from "@/lib/deviceInfo";
import { authHeaders } from "@/lib/session";
import {
  clearAdminSession,
  clearReauthToken,
  getAdminToken,
  getReauthToken,
  setAdminSession,
  setReauthToken,
  type AdminIdentity,
} from "./adminSession";

// --------------------------------------------------------------- API types

export interface AdminPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface AdminLoginResult {
  token: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  idleMinutes: number;
  maxHours: number;
  admin: AdminIdentity;
  reauthTtlSeconds: number;
  destructiveActionsRequireReauth: boolean;
}

export interface AdminMeResult {
  admin: AdminIdentity;
  session: {
    idleExpiresAt: string;
    absoluteExpiresAt: string;
    lastSeenAt: string;
  };
  features: { uploadJobs: boolean; archive: boolean; admin: boolean };
}

export type StorageProvider = "cloudinary" | "r2";

export interface AdminStorageAccount {
  key: string;
  label: string;
  source: "env" | "db";
  provider: StorageProvider;
  cloudName: string;
  bucket: string | null;
  region: string | null;
  endpoint: string | null;
  publicBaseUrl: string | null;
  apiKeyLast4: string | null;
  accessKeyLast4: string | null;
  status: "active" | "readonly" | "draining" | "disabled";
  priority: number;
  weight: number;
  capacityBytes: number | null;
  maxFileBytes: number | null;
  trackedBytes: number;
  assetCount: number;
  archivedBytes: number;
  archivedCount: number;
  supersededCount: number;
  replicaBytes: number;
  replicaCount: number;
  usedBytes: number;
  usagePct: number | null;
  usage: {
    storageBytes?: number;
    storagePct?: number;
    bandwidthBytes?: number;
    requests?: number;
    error?: string;
  } | null;
  health: { state: "ok" | "degraded" | "down"; checkedAt?: string | null; lastError?: string | null };
  canRemove: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStorageSettings {
  strategy: "fill-first" | "least-used" | "round-robin";
  fillThresholdPct: number;
  defaultAcceptingUploads: boolean;
  primaryStorageAccountKey: string | null;
  primaryServerUrl: string | null;
  secondaryServerUrl: string | null;
  rateLimits: {
    general: number;
    access: number;
    sensitive: number;
    vault: number;
    uploadJob: number;
    admin: number;
  };
  rateLimitExemptVaultIds: string[];
  maxUploadFileBytes: number;
  uploadMaxFileBytesOverride: number | null;
  defaultMaxUploadFileBytes: number;
  vpsEnabled: boolean;
  roundRobinCursor?: number;
  replicationEnabled: boolean;
  replicationCopies: number;
  replicationTargetKeys: string[];
}

export interface AdminStorageOverview {
  accounts: AdminStorageAccount[];
  settings: AdminStorageSettings;
}

export interface AdminMigration {
  id: string;
  sourceKey: string;
  targetKey: string | null;
  status: string;
  movedCount: number;
  failedCount: number;
  lastError?: string | null;
  startedBy?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminVault {
  vaultId: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  status: string;
  isAdmin: boolean;
  destroyedAt: string | null;
  destroyedReason: string | null;
  shareEnabled: boolean;
  shareCode: string | null;
  storageAccountKey: string | null;
  storagePin: string | null;
  mediaCount: number;
  activeMediaCount: number;
  trashCount: number;
  mediaBytes: number;
  mediaSize: string;
  archivedCount: number;
  archivedBytes: number;
  deletedCount: number;
  deletedBytes: number;
  recoveryEmail: string | null;
  scheduledDestroyAt: string | null;
  biometricRequired: boolean;
}

export interface AdminVaultOpenResult {
  vault: Vault;
  token: string;
  expiresAt: string;
}

export interface AdminBackup {
  backupId: string;
  type: string;
  status: string;
  note: string;
  createdBy: string | null;
  scope: string;
  vaultCount: number;
  mediaCount: number;
  sizeBytes: number;
  error: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminVaultDetail {
  vault: AdminVault;
  grant: ArchiveGrant | null;
  jobs: UploadJob[];
}

export interface AdminArchiveItem extends ArchivedMediaItem {
  moveAttempts: number;
  deleteBatchId?: string | null;
}

export interface AdminDbStats {
  database: {
    connected: boolean;
    name: string | null;
    collections: number;
    objects: number;
    dataSize: number;
    storageSize: number;
    indexSize: number;
    totalSize: number;
    limitBytes: number | null;
    usagePct: number | null;
    error: string | null;
  };
  counts: {
    vaults: number;
    activeVaults: number;
    archivedVaults: number;
    uploadJobs: number;
    completedJobs: number;
    failedJobs: number;
    archivedMedia: number;
    archiveRequests: number;
    pendingRequests: number;
    adminSessions: number;
    auditEntries: number;
    activityLogs: number;
    challenges: number;
    storageAccounts: number;
  };
  storage: {
    liveBytes: number;
    totalBytes: number;
    capacityBytes: number;
    archivedBytes: number;
    accounts: number;
  };
  generatedAt: string;
}

export interface AdminAuditLog {
  id: string;
  adminVaultId: string;
  action: string;
  target: { type: string | null; id: string | null };
  details: Record<string, unknown>;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AdminOverview {
  stats: AdminDbStats;
  accounts: AdminStorageAccount[];
  archive: {
    count: number;
    bytes: number;
    pendingMoves: number;
    pendingRequests: number;
  };
  deletedMedia: {
    count: number;
    bytes: number;
    keptFiles: number;
  };
  vaults: {
    total: number;
    active: number;
    destroyed: number;
    scheduledDestruction: number;
    trashItems: number;
  };
  backups: {
    count: number;
    latest: Pick<AdminBackup, "backupId" | "status" | "completedAt" | "createdAt"> | null;
  };
  jobs: Record<string, number>;
  recentAudit: AdminAuditLog[];
  limits: {
    mongoStorageLimitBytes: number | null;
    archiveAccessMaxDays: number;
    uploadJobTtlHours: number;
  };
}

export interface AdminHealth {
  accounts: Array<{
    key: string;
    label: string;
    status: string;
    health: { state: string; checkedAt?: string | null; lastError?: string | null };
    usage: AdminStorageAccount["usage"];
  }>;
  checkedAt: string;
}

export interface AdminAccountCreateInput {
  provider?: StorageProvider;
  label: string;
  // Cloudinary
  cloudName?: string;
  apiKey?: string;
  apiSecret?: string;
  // Cloudflare R2 / S3-compatible
  bucket?: string;
  region?: string;
  endpoint?: string;
  publicBaseUrl?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  priority?: number;
  weight?: number;
  capacityBytes?: number | null;
  maxFileBytes?: number | null;
}

export interface AdminAccountUpdateInput {
  label?: string;
  status?: AdminStorageAccount["status"];
  priority?: number;
  weight?: number;
  capacityBytes?: number | null;
  maxFileBytes?: number | null;
  bucket?: string;
  region?: string;
  endpoint?: string;
  publicBaseUrl?: string | null;
}

export interface AdminStorageCredentialsInput {
  apiKey?: string;
  apiSecret?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export interface AdminVaultQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: "active" | "destroyed" | "all";
}

export interface AdminArchiveQuery {
  vaultId?: string;
  page?: number;
  limit?: number;
  search?: string;
  status?: "archived" | "deleted" | "restored" | "all";
  moveState?: "pending" | "moved" | "failed" | "kept" | "all";
  deletedVia?: string;
  sort?: "newest" | "oldest" | "largest";
}

export interface AdminRequestQuery {
  vaultId?: string;
  status?: ArchiveRequest["status"] | "all";
  page?: number;
  limit?: number;
}

export interface AdminGrantQuery {
  vaultId?: string;
  active?: "true" | "false" | "all";
  page?: number;
  limit?: number;
}

export interface AdminJobQuery {
  vaultId?: string;
  status?: string;
  page?: number;
  limit?: number;
}

export interface AdminAuditQuery {
  page?: number;
  limit?: number;
  action?: string;
  adminVaultId?: string;
}

// -------------------------------------------------------------- API errors

export class AdminApiError extends Error {
  status: number;
  code: string | null;
  retryable: boolean;
  details: unknown;

  constructor(
    message: string,
    options: { status?: number; code?: string | null; retryable?: boolean; details?: unknown } = {},
  ) {
    super(message);
    this.name = "AdminApiError";
    this.status = options.status ?? 0;
    this.code = options.code ?? null;
    this.retryable = Boolean(options.retryable);
    this.details = options.details ?? null;
  }
}

export class ReauthRequiredError extends AdminApiError {
  constructor(message = "Confirm your password to continue.") {
    super(message, { status: 403, code: "REAUTH_REQUIRED" });
    this.name = "ReauthRequiredError";
  }
}

// ----------------------------------------------------------------- helpers

type QueryValue = string | number | boolean | null | undefined;

function queryString(params?: Record<string, QueryValue>): string {
  if (!params) return "";
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : "";
}

interface RequestOptions {
  auth?: boolean;
  reauth?: boolean;
  vaultId?: string;
}

async function adminRequest<T>(
  path: string,
  init: RequestInit = {},
  { auth = true, reauth = false, vaultId }: RequestOptions = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  Object.entries(getDeviceHeaders()).forEach(([key, value]) => {
    if (value && !headers.has(key)) headers.set(key, value);
  });

  if (auth) {
    const token = getAdminToken();
    if (!token) {
      clearAdminSession();
      throw new AdminApiError("Admin session expired. Sign in again.", {
        status: 401,
        code: "ADMIN_AUTH_REQUIRED",
      });
    }
    headers.set("X-Admin-Token", token);
  }

  if (vaultId) {
    const token = authHeaders(vaultId).Authorization;
    if (!token) {
      throw new AdminApiError("Unlock this admin vault before opening the admin console.", {
        status: 401,
        code: "VAULT_SESSION_REQUIRED",
      });
    }
    headers.set("Authorization", token);
  }

  if (reauth) {
    const token = getReauthToken();
    if (!token) throw new ReauthRequiredError();
    headers.set("X-Admin-Reauth", token);
  }

  let response: Response;
  try {
    response = await fetchApi(path, {
      ...init,
      headers,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new AdminApiError("Could not reach the Media Vault API.", {
      code: "NETWORK_ERROR",
      retryable: true,
    });
  }

  if (!response.ok) {
    const text = await response.text();
    interface ErrorPayload {
      message?: string;
      code?: string;
      retryable?: boolean;
      details?: unknown;
    }
    let payload: ErrorPayload | null = null;
    try {
      payload = JSON.parse(text) as ErrorPayload;
    } catch {
      // Non-JSON error body (proxy, gateway, etc.).
    }
    const code = payload?.code ?? null;
    const message = payload?.message || text || `Request failed (${response.status})`;

    if (response.status === 401 && code && code.startsWith("ADMIN_")) {
      clearAdminSession();
    }
    if (response.status === 403 && code === "REAUTH_REQUIRED") {
      clearReauthToken();
      throw new ReauthRequiredError(message);
    }

    throw new AdminApiError(message, {
      status: response.status,
      code,
      retryable: Boolean(payload?.retryable),
      details: payload?.details,
    });
  }

  return response.json() as Promise<T>;
}

// -------------------------------------------------------------------- API

export const adminApi = {
  // auth
  async login(vaultId: string, password: string): Promise<AdminLoginResult> {
    const result = await adminRequest<AdminLoginResult & { success: boolean }>(
      "/api/admin/auth/login",
      { method: "POST", body: JSON.stringify({ vaultId, password }) },
      { auth: false },
    );
    return result;
  },

  async loginFromVaultSession(vaultId: string): Promise<AdminLoginResult> {
    return adminRequest<AdminLoginResult & { success: boolean }>(
      "/api/admin/auth/from-vault",
      { method: "POST" },
      { auth: false, vaultId },
    );
  },

  async me(): Promise<AdminMeResult> {
    return adminRequest<AdminMeResult & { success: boolean }>("/api/admin/auth/me");
  },

  async refreshSession(): Promise<AdminLoginResult> {
    const result = await adminRequest<AdminLoginResult & { success: boolean }>(
      "/api/admin/auth/refresh",
      { method: "POST" },
    );
    setAdminSession(result);
    return result;
  },

  async reauth(password: string): Promise<{ token: string; expiresInSeconds: number }> {
    const result = await adminRequest<{
      success: boolean;
      reauthToken: string;
      expiresInSeconds: number;
    }>("/api/admin/auth/reauth", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    setReauthToken(result.reauthToken, result.expiresInSeconds);
    return { token: result.reauthToken, expiresInSeconds: result.expiresInSeconds };
  },

  async logout(): Promise<void> {
    try {
      await adminRequest<{ success: boolean }>("/api/admin/auth/logout", { method: "POST" });
    } finally {
      clearAdminSession();
    }
  },

  // overview / health
  async getOverview(): Promise<AdminOverview> {
    const result = await adminRequest<{ success: boolean; overview: AdminOverview }>(
      "/api/admin/overview",
    );
    return result.overview;
  },

  async getHealth(): Promise<AdminHealth> {
    const result = await adminRequest<{ success: boolean; health: AdminHealth }>(
      "/api/admin/health",
    );
    return result.health;
  },

  // storage
  async getStorage(): Promise<AdminStorageOverview> {
    return adminRequest<{ success: boolean } & AdminStorageOverview>("/api/admin/storage/accounts");
  },

  async createAccount(input: AdminAccountCreateInput): Promise<AdminStorageAccount> {
    const result = await adminRequest<{ success: boolean; account: AdminStorageAccount }>(
      "/api/admin/storage/accounts",
      { method: "POST", body: JSON.stringify(input) },
      { reauth: true },
    );
    return result.account;
  },

  async updateAccount(key: string, input: AdminAccountUpdateInput): Promise<AdminStorageAccount> {
    const result = await adminRequest<{ success: boolean; account: AdminStorageAccount }>(
      `/api/admin/storage/accounts/${encodeURIComponent(key)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      { reauth: true },
    );
    return result.account;
  },

  async retireAccount(key: string): Promise<AdminStorageAccount> {
    const result = await adminRequest<{ success: boolean; account: AdminStorageAccount }>(
      `/api/admin/storage/accounts/${encodeURIComponent(key)}`,
      { method: "DELETE" },
      { reauth: true },
    );
    return result.account;
  },

  async rotateCredentials(
    key: string,
    input: { apiKey: string; apiSecret: string },
  ): Promise<AdminStorageAccount> {
    const result = await adminRequest<{ success: boolean; account: AdminStorageAccount }>(
      `/api/admin/storage/accounts/${encodeURIComponent(key)}/rotate`,
      { method: "POST", body: JSON.stringify(input) },
      { reauth: true },
    );
    return result.account;
  },

  async testAccount(key: string): Promise<AdminStorageAccount> {
    const result = await adminRequest<{ success: boolean; account: AdminStorageAccount }>(
      `/api/admin/storage/accounts/${encodeURIComponent(key)}/test`,
      { method: "POST" },
    );
    return result.account;
  },

  async refreshUsage(key: string): Promise<AdminStorageAccount> {
    const result = await adminRequest<{ success: boolean; account: AdminStorageAccount }>(
      `/api/admin/storage/accounts/${encodeURIComponent(key)}/refresh-usage`,
      { method: "POST" },
    );
    return result.account;
  },

  async getStorageSettings(): Promise<AdminStorageSettings> {
    const result = await adminRequest<{ success: boolean; settings: AdminStorageSettings }>(
      "/api/admin/storage/settings",
    );
    return result.settings;
  },

  async updateStorageSettings(
    input: Partial<
      Pick<
        AdminStorageSettings,
        | "strategy"
        | "fillThresholdPct"
        | "defaultAcceptingUploads"
        | "primaryStorageAccountKey"
        | "primaryServerUrl"
        | "secondaryServerUrl"
        | "rateLimits"
        | "rateLimitExemptVaultIds"
        | "uploadMaxFileBytesOverride"
      >
    >,
  ): Promise<AdminStorageSettings> {
    const result = await adminRequest<{ success: boolean; settings: AdminStorageSettings }>(
      "/api/admin/storage/settings",
      { method: "PATCH", body: JSON.stringify(input) },
      { reauth: true },
    );
    return result.settings;
  },

  async listMigrations(): Promise<AdminMigration[]> {
    const result = await adminRequest<{ success: boolean; migrations: AdminMigration[] }>(
      "/api/admin/storage/migrations",
    );
    return result.migrations;
  },

  async startMigration(input: { sourceKey: string; targetKey?: string | null }): Promise<AdminMigration> {
    const result = await adminRequest<{ success: boolean; migration: AdminMigration }>(
      "/api/admin/storage/migrations",
      { method: "POST", body: JSON.stringify(input) },
      { reauth: true },
    );
    return result.migration;
  },

  async runMigration(id: string): Promise<Record<string, unknown>> {
    const result = await adminRequest<{ success: boolean; result: Record<string, unknown> }>(
      `/api/admin/storage/migrations/${encodeURIComponent(id)}/run`,
      { method: "POST" },
    );
    return result.result;
  },

  async cancelMigration(id: string): Promise<{ id: string; status: string }> {
    const result = await adminRequest<{ success: boolean; migration: { id: string; status: string } }>(
      `/api/admin/storage/migrations/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      { reauth: true },
    );
    return result.migration;
  },

  // vaults
  async listVaults(
    params: AdminVaultQuery = {},
  ): Promise<{ vaults: AdminVault[]; pagination: AdminPagination }> {
    return adminRequest(`/api/admin/vaults${queryString({ ...params })}`);
  },

  async getVault(vaultId: string): Promise<AdminVaultDetail> {
    return adminRequest<{ success: boolean } & AdminVaultDetail>(
      `/api/admin/vaults/${encodeURIComponent(vaultId)}`,
    );
  },

  async openVault(vaultId: string): Promise<AdminVaultOpenResult> {
    return adminRequest<{ success: boolean } & AdminVaultOpenResult>(
      `/api/admin/vaults/${encodeURIComponent(vaultId)}/open`,
    );
  },

  async pinVault(vaultId: string, storageAccountKey: string | null): Promise<void> {
    await adminRequest(
      `/api/admin/vaults/${encodeURIComponent(vaultId)}/pin`,
      { method: "PATCH", body: JSON.stringify({ storageAccountKey }) },
      { reauth: true },
    );
  },

  async destroyVault(vaultId: string): Promise<void> {
    await adminRequest(
      `/api/admin/vaults/${encodeURIComponent(vaultId)}`,
      { method: "DELETE" },
      { reauth: true },
    );
  },

  // archive
  async listArchive(
    params: AdminArchiveQuery = {},
  ): Promise<{ items: AdminArchiveItem[]; pagination: AdminPagination }> {
    return adminRequest(`/api/admin/archive${queryString({ ...params })}`);
  },

  async getArchiveItem(id: string): Promise<AdminArchiveItem> {
    const result = await adminRequest<{ success: boolean; item: AdminArchiveItem }>(
      `/api/admin/archive/${encodeURIComponent(id)}`,
    );
    return result.item;
  },

  async getArchiveAccess(id: string, mode: "view" | "download"): Promise<ArchiveAccess> {
    const result = await adminRequest<{ success: boolean; access: ArchiveAccess }>(
      `/api/admin/archive/${encodeURIComponent(id)}/access?mode=${mode}`,
    );
    return result.access;
  },

  async restoreArchiveItem(id: string): Promise<AdminArchiveItem> {
    const result = await adminRequest<{ success: boolean; item: AdminArchiveItem }>(
      `/api/admin/archive/${encodeURIComponent(id)}/restore`,
      { method: "POST" },
      { reauth: true },
    );
    return result.item;
  },

  async listRequests(
    params: AdminRequestQuery = {},
  ): Promise<{ requests: ArchiveRequest[]; pagination: AdminPagination }> {
    return adminRequest(`/api/admin/archive-requests${queryString({ ...params })}`);
  },

  async approveRequest(
    id: string,
    input: {
      all?: boolean;
      archivedIds?: string[];
      allowView?: boolean;
      allowDownload?: boolean;
      durationDays?: number;
      decisionNote?: string;
    },
  ): Promise<{ grant: ArchiveGrant; request: ArchiveRequest }> {
    return adminRequest(
      `/api/admin/archive-requests/${encodeURIComponent(id)}/approve`,
      { method: "POST", body: JSON.stringify(input) },
      { reauth: true },
    );
  },

  async rejectRequest(id: string, decisionNote?: string): Promise<ArchiveRequest> {
    const result = await adminRequest<{ success: boolean; request: ArchiveRequest }>(
      `/api/admin/archive-requests/${encodeURIComponent(id)}/reject`,
      { method: "POST", body: JSON.stringify({ decisionNote }) },
      { reauth: true },
    );
    return result.request;
  },

  async listGrants(
    params: AdminGrantQuery = {},
  ): Promise<{ grants: ArchiveGrant[]; pagination: AdminPagination }> {
    return adminRequest(`/api/admin/archive-grants${queryString({ ...params })}`);
  },

  async revokeGrant(id: string): Promise<ArchiveGrant> {
    const result = await adminRequest<{ success: boolean; grant: ArchiveGrant }>(
      `/api/admin/archive-grants/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      { reauth: true },
    );
    return result.grant;
  },

  // jobs + maintenance
  async listJobs(
    params: AdminJobQuery = {},
  ): Promise<{ jobs: UploadJob[]; pagination: AdminPagination }> {
    return adminRequest(`/api/admin/jobs${queryString({ ...params })}`);
  },

  async cancelJob(jobId: string): Promise<UploadJob> {
    const result = await adminRequest<{ success: boolean; job: UploadJob }>(
      `/api/admin/jobs/${encodeURIComponent(jobId)}`,
      { method: "DELETE" },
      { reauth: true },
    );
    return result.job;
  },

  async runSweep(): Promise<Record<string, unknown>> {
    const result = await adminRequest<{ success: boolean; summary: Record<string, unknown> }>(
      "/api/admin/sweep",
      { method: "POST" },
    );
    return result.summary;
  },

  // database + audit
  async getDbStats(): Promise<AdminDbStats> {
    const result = await adminRequest<{ success: boolean; stats: AdminDbStats }>(
      "/api/admin/db-stats",
    );
    return result.stats;
  },

  async cleanupDb(): Promise<Record<string, number>> {
    const result = await adminRequest<{ success: boolean; result: Record<string, number> }>(
      "/api/admin/db-cleanup",
      { method: "POST" },
      { reauth: true },
    );
    return result.result;
  },

  async getAudit(
    params: AdminAuditQuery = {},
  ): Promise<{ logs: AdminAuditLog[]; pagination: AdminPagination }> {
    return adminRequest(`/api/admin/audit${queryString({ ...params })}`);
  },
};
