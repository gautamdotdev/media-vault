import type { Vault, VaultMap, MediaItem } from "@/components/vault/types";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import { authHeaders } from "./session";
import { getDeviceHeaders } from "./deviceInfo";

const base = (import.meta.env.VITE_API_BASE_URL ?? "").trim();
if (import.meta.env.PROD && !base) {
  console.error("[api] VITE_API_BASE_URL is not set. Set it in Vercel and redeploy the frontend.");
}
function normalizeApiBase(value: string): string {
  let normalized = value.trim();
  while (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
  if (normalized.endsWith("/api")) normalized = normalized.slice(0, -4);
  return normalized;
}

const DEFAULT_API_BASE = normalizeApiBase(base);
const API_ENDPOINTS_CACHE_KEY = "media-vault-api-endpoints";
type ApiEndpointConfig = {
  primaryServerUrl?: string | null;
  secondaryServerUrl?: string | null;
  maxUploadFileBytes?: number;
  fetchedAt?: number;
};

let configuredMaxUploadFileBytes = 500 * 1024 * 1024;
const API_ENDPOINT_CONFIG_TTL_MS = 5 * 60 * 1000;

function isApiEndpointConfig(value: unknown): value is ApiEndpointConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as Record<string, unknown>;
  return ["primaryServerUrl", "secondaryServerUrl"].every(
    (key) => config[key] === undefined || config[key] === null || typeof config[key] === "string",
  ) && (config.maxUploadFileBytes === undefined ||
    (typeof config.maxUploadFileBytes === "number" &&
      Number.isFinite(config.maxUploadFileBytes) &&
      config.maxUploadFileBytes > 0)) &&
    (config.fetchedAt === undefined ||
      (typeof config.fetchedAt === "number" && Number.isFinite(config.fetchedAt)));
}

let apiBases = [DEFAULT_API_BASE];
let activeApiBaseIndex = 0;
let endpointInitialization: Promise<void> | null = null;
export const API_BASE = DEFAULT_API_BASE;
export const getApiBase = () => apiBases[activeApiBaseIndex] ?? DEFAULT_API_BASE;
export const getMaxUploadFileBytes = () => configuredMaxUploadFileBytes;
export const setMaxUploadFileBytes = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return;
  configuredMaxUploadFileBytes = value;
  try {
    const cached = window.localStorage.getItem(API_ENDPOINTS_CACHE_KEY);
    if (!cached) return;
    const config: unknown = JSON.parse(cached);
    if (!isApiEndpointConfig(config)) return;
    window.localStorage.setItem(
      API_ENDPOINTS_CACHE_KEY,
      JSON.stringify({ ...config, maxUploadFileBytes: value, fetchedAt: Date.now() }),
    );
  } catch (error) {
    console.warn("[api] Could not cache the upload size setting in this browser.", error);
  }
};
export const apiUrl = (path: string) =>
  getApiBase() + (path.startsWith("/") ? path : "/" + path);

export function configureApiEndpoints({
  primaryServerUrl,
  secondaryServerUrl,
  maxUploadFileBytes,
  fetchedAt,
}: {
  primaryServerUrl?: string | null;
  secondaryServerUrl?: string | null;
  maxUploadFileBytes?: number;
  fetchedAt?: number;
}): void {
  apiBases = [
    ...new Set(
      [primaryServerUrl || DEFAULT_API_BASE, secondaryServerUrl, DEFAULT_API_BASE]
        .map((value) => normalizeApiBase(value || "")),
    ),
  ];
  if (!apiBases.length) apiBases = [""];
  activeApiBaseIndex = 0;
  if (maxUploadFileBytes !== undefined) configuredMaxUploadFileBytes = maxUploadFileBytes;
  try {
    window.localStorage.setItem(
      API_ENDPOINTS_CACHE_KEY,
      JSON.stringify({
        primaryServerUrl,
        secondaryServerUrl,
        maxUploadFileBytes: configuredMaxUploadFileBytes,
        fetchedAt: fetchedAt ?? Date.now(),
      }),
    );
  } catch (error) {
    console.warn("[api] Could not cache server URL settings in this browser.", error);
  }
}

export function initializeApiEndpoints(): Promise<void> {
  if (endpointInitialization) return endpointInitialization;
  endpointInitialization = (async () => {
    let hasCachedEndpoints = false;
    let cachedEndpointsAreFresh = false;
    try {
      const cached = window.localStorage.getItem(API_ENDPOINTS_CACHE_KEY);
      if (cached) {
        const config: unknown = JSON.parse(cached);
        if (isApiEndpointConfig(config)) {
          configureApiEndpoints({ ...config, fetchedAt: config.fetchedAt ?? 0 });
          hasCachedEndpoints = true;
          cachedEndpointsAreFresh =
            typeof config.fetchedAt === "number" &&
            Date.now() - config.fetchedAt >= 0 &&
            Date.now() - config.fetchedAt < API_ENDPOINT_CONFIG_TTL_MS &&
            typeof config.maxUploadFileBytes === "number";
        } else {
          console.warn("[api] Cached server URL settings have an invalid shape.");
        }
      }
    } catch (error) {
      console.warn("[api] Cached server URL settings could not be read.", error);
    }

    if (cachedEndpointsAreFresh) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch(`${DEFAULT_API_BASE}/api/runtime-config`, {
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
      });
      if (!response.ok) return;
      const config: unknown = await response.json();
      if (isApiEndpointConfig(config)) configureApiEndpoints(config);
      else console.warn("[api] Runtime server config has an invalid shape.");
    } catch (error) {
      console.warn(
        `[api] Runtime server config unavailable; using ${hasCachedEndpoints ? "cached" : "build-time"} API URLs.`,
        error,
      );
    } finally {
      window.clearTimeout(timeout);
    }
  })();
  return endpointInitialization;
}

export async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  await initializeApiEndpoints();
  const startIndex = activeApiBaseIndex;
  let lastError: unknown;
  for (let offset = 0; offset < apiBases.length; offset += 1) {
    const index = (startIndex + offset) % apiBases.length;
    const url = apiBases[index] + (path.startsWith("/") ? path : `/${path}`);
    try {
      const response = await fetch(url, init);
      activeApiBaseIndex = index;
      return response;
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not reach any configured API server.");
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  await initializeApiEndpoints();
  const url = apiUrl(path);
  if (!import.meta.env.PROD) {
    console.log(`[api] ${init?.method || "GET"} ${url}`);
  }
  const headers = new Headers(init?.headers);
  Object.entries(getDeviceHeaders()).forEach(([key, value]) => {
    if (value && !headers.has(key)) headers.set(key, value);
  });
  const response = await fetchApi(path, { ...init, headers });
  const resolvedUrl = apiUrl(path);
  if (!response.ok) {
    const text = await response.text();
    let message = text || "Request failed";
    try {
      const data = JSON.parse(text);
      // A shape without `success` means this isn't the Media Vault API — almost
      // always a wrong VITE_API_BASE_URL (wrong port or another local project).
      if (data.error && data.success === undefined) {
        message = `${data.error} — ${resolvedUrl} is not the Media Vault API. Check the configured API server URLs and that the backend is running.`;
      } else {
        message = data.message || message;
      }
    } catch { /* ignore */ }
    const err = new Error(message) as Error & { status?: number; url?: string };
    err.status = response.status;
    err.url = resolvedUrl;
    throw err;
  }
  return response.json();
};

export interface UploadSignatureResponse {
  provider?: "cloudinary" | "r2";
  signature?: string;
  timestamp?: number;
  api_key?: string;
  cloud_name?: string;
  upload_url?: string;
  method?: string;
  headers?: Record<string, string>;
  resource_type: string;
  public_id: string;
  upload_id?: string;
  chunked: boolean;
  chunk_size: number;
  total_chunks: number;
  max_file_size: number;
}

export interface UploadedMediaItem {
  id: string;
  type: 'image' | 'video';
  name: string;
  size: string;
  date: string;
  url: string;
  public_id: string;
  duration?: string;
  cloudinaryPublicId: string;
  folderId?: string | null;
}

export interface AccessVaultResult {
  success: boolean;
  vault?: Vault;
  token?: string;
  expiresAt?: string;
  biometricRequired?: boolean;
  pendingToken?: string;
  vaultId?: string;
  setupRequired?: boolean;
}

export interface BiometricCredentialInfo {
  credentialId: string;
  deviceName: string;
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  lastUsedAt: string | null;
  registeredAt: string;
}

export interface BiometricStatus {
  required: boolean;
  hasRecoveryCodes: boolean;
  remainingRecoveryCodes: number;
  credentials: BiometricCredentialInfo[];
}

export interface BiometricSessionResult {
  success: boolean;
  vault: Vault;
  token: string;
  expiresAt: string;
}

export type ActivityCategory = "security" | "share" | "media" | "vault" | "settings";
export type ActivityStatus = "success" | "failed" | "warning";
export type ActivitySeverity = "info" | "success" | "warning" | "critical";

export interface ActivityLogEntry {
  id: string;
  action: string;
  category: ActivityCategory;
  severity: ActivitySeverity;
  status: ActivityStatus;
  summary: string;
  actor: {
    type?: "owner" | "device" | "shared-link" | "system" | "unknown";
    name?: string;
    credentialId?: string | null;
  };
  ip: string | null;
  location: {
    city?: string | null;
    region?: string | null;
    country?: string | null;
    countryCode?: string | null;
    timezone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    source?: string;
  };
  device: {
    deviceId?: string | null;
    name?: string;
    type?: "desktop" | "mobile" | "tablet" | "unknown";
    browser?: string;
    browserVersion?: string | null;
    os?: string;
    platform?: string | null;
    language?: string | null;
    timezone?: string | null;
    screen?: string | null;
    userAgent?: string | null;
  };
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ActivityLogResponse {
  success: boolean;
  logs: ActivityLogEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
  summary: {
    total: number;
    security: number;
    failed: number;
    devices: number;
    lastLoginAt: string | null;
  };
}

export interface CreateVaultResult {
  success: boolean;
  vault: Vault;
  token: string;
  expiresAt: string;
  setupRequired?: boolean;
  recoveryCodes?: string[];
}

// ---------------------------------------------------------------- Upload v2

export type UploadJobStatus =
  | "created"
  | "uploading"
  | "retrying"
  | "stalled"
  | "uploaded"
  | "finalizing"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";

export interface UploadJobSignature extends UploadSignatureResponse {
  signatureExpiresAt?: string;
  job_id?: string;
}

export interface UploadJob {
  jobId: string;
  clientId: string;
  vaultId: string;
  batchId: string | null;
  fileName: string;
  fileSize: number;
  mimeType: string | null;
  resourceType: "image" | "video" | "auto";
  folderId?: string | null;
  fingerprint?: string | null;
  storageAccountKey: string;
  publicId: string;
  uploadId: string;
  chunked: boolean;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  bytesUploaded: number;
  status: UploadJobStatus;
  attempts: number;
  autoRetryRound: number;
  lastError: { code?: string | null; message?: string | null; retryable?: boolean; at?: string | null } | null;
  deviceId?: string | null;
  deviceName?: string | null;
  heartbeatAt?: string | null;
  mediaId?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  signature?: UploadJobSignature | null;
}

export interface UploadJobCreateInput {
  clientId: string;
  fileName: string;
  fileSize: number;
  mimeType?: string;
  resourceType?: "image" | "video" | "auto";
  lastModified?: number;
  fingerprint?: string;
  folderId?: string | null;
}

export interface CompleteUploadJobResult {
  media: MediaItem | null;
  mediaCount: number;
  job: UploadJob;
  alreadyCompleted?: boolean;
}

// ------------------------------------------------------------------ Archive

export interface ArchiveGrant {
  id: string;
  vaultId: string;
  requestId?: string | null;
  all: boolean;
  archivedIds: string[];
  allowView: boolean;
  allowDownload: boolean;
  startsAt: string;
  expiresAt: string;
  revokedAt?: string | null;
  accessCount: number;
  lastAccessAt?: string | null;
}

export interface ArchiveRequest {
  id: string;
  vaultId: string;
  scope: { type: "all" | "selected"; archivedIds: string[] };
  note: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | "expired";
  decidedBy?: string | null;
  decisionNote?: string | null;
  decidedAt?: string | null;
  grantId?: string | null;
  createdAt: string;
}

export interface ArchivedMediaItem {
  id: string;
  vaultId: string;
  vaultName: string | null;
  originalMediaId: string;
  type: "image" | "video";
  name: string;
  size: string;
  sizeBytes: number;
  date: string;
  duration?: string | null;
  format?: string | null;
  resourceType: string;
  storageAccountKey: string;
  moveState: string;
  moveError?: string | null;
  deletedAt: string;
  deletedVia?: string;
  status: "archived" | "deleted" | "restored";
  restoredAt?: string | null;
  createdAt: string;
}

export interface ArchiveSummary {
  count: number;
  bytes: number;
  oldest: string | null;
  newest: string | null;
  grant: ArchiveGrant | null;
  pendingRequest: ArchiveRequest | null;
}

export interface ArchiveAccess {
  url: string;
  expiresAt: string;
  style: string;
  item?: { id: string; name: string; type: string };
}

export interface Paginated<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
}


export const api = {
  async getVaults(ids: string[]): Promise<VaultMap> {
    if (!ids.length) return {};
    const query = encodeURIComponent(ids.join(","));
    const data = await request<{ vaults: VaultMap }>(`/api/vaults?ids=${query}`);
    return data.vaults;
  },

  async createVault(payload: { name: string; password: string; description?: string; biometricRequired?: boolean }): Promise<CreateVaultResult> {
    return request<CreateVaultResult>("/api/vaults", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  async accessVault(vaultId: string, password: string): Promise<AccessVaultResult> {
    return request<AccessVaultResult>("/api/vaults/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vaultId, password }),
    });
  },

  async getVaultBySession(vaultId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}`, {
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  async saveVault(vaultId: string, vault: Vault): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify(vault),
    });
    return data.vault;
  },

  async getUploadSignature(payload: {
    vaultId: string;
    fileName: string;
    fileSize: number;
    resourceType?: string;
    folderId?: string | null;
  }): Promise<UploadSignatureResponse> {
    return request<UploadSignatureResponse>("/api/uploads/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(payload.vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async getChunkUploadSignature(payload: {
    vaultId: string;
    publicId: string;
    chunkIndex: number;
    totalChunks: number;
    fileSize: number;
    resourceType?: string;
  }): Promise<UploadSignatureResponse> {
    return request<UploadSignatureResponse>("/api/uploads/sign-chunk", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(payload.vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async addMediaToVault(vaultId: string, media: UploadedMediaItem[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ media }),
    });
    return data.vault;
  },

  async getVaultMedia(
    vaultId: string,
    params: { page?: number; limit?: number; filter?: string; sort?: string; search?: string } = {}
  ): Promise<{ media: MediaItem[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', params.page.toString());
    if (params.limit) query.set('limit', params.limit.toString());
    if (params.filter) query.set('filter', params.filter);
    if (params.sort) query.set('sort', params.sort);
    if (params.search) query.set('search', params.search);
    
    const data = await request<{ 
      media: MediaItem[]; 
      pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } 
    }>(`/api/vaults/${vaultId}/media?${query.toString()}`, {
      headers: authHeaders(vaultId),
    });
    return data;
  },

  async getActivityLogs(
    vaultId: string,
    params: {
      page?: number;
      limit?: number;
      category?: ActivityCategory | "all";
      status?: ActivityStatus | "all";
      search?: string;
      action?: string;
    } = {},
  ): Promise<ActivityLogResponse> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.category && params.category !== "all") query.set("category", params.category);
    if (params.status && params.status !== "all") query.set("status", params.status);
    if (params.search) query.set("search", params.search);
    if (params.action) query.set("action", params.action);
    return request<ActivityLogResponse>(`/api/vaults/${vaultId}/logs?${query.toString()}`, {
      headers: authHeaders(vaultId),
    });
  },

  async logActivity(
    vaultId: string,
    action: "vault_locked" | "vault_exported",
    details?: Record<string, unknown>,
  ): Promise<{ success: boolean }> {
    return request(`/api/vaults/${vaultId}/logs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ action, details }),
    });
  },

  async getSharedVaultMedia(
    shareCode: string,
    params: { page?: number; limit?: number; filter?: string; search?: string } = {}
  ): Promise<{ media: MediaItem[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', params.page.toString());
    if (params.limit) query.set('limit', params.limit.toString());
    if (params.filter) query.set('filter', params.filter);
    if (params.search) query.set('search', params.search);
    
    const data = await request<{ 
      media: MediaItem[]; 
      pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } 
    }>(`/api/public/vault/${shareCode}/media?${query.toString()}`);
    return data;
  },

  async uploadMedia(
    vaultId: string,
    files: File[],
    onProgress?: (fileIndex: number, percent: number, bytesLoaded: number, bytesTotal: number) => void,
  ): Promise<Vault> {
    const uploadOne = (file: File, index: number, attempt = 0): Promise<Vault> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const formData = new FormData();
        formData.append("files", file);

        xhr.upload.addEventListener("progress", (event) => {
          if (event.lengthComputable && onProgress) {
            const percent = Math.round((event.loaded / event.total) * 100);
            onProgress(index, percent, event.loaded, event.total);
          }
        });

        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const data = JSON.parse(xhr.responseText);
              onProgress?.(index, 100, file.size, file.size);
              resolve(data.vault);
            } catch {
              reject(new Error("Failed to parse response"));
            }
          } else {
            let errMsg = xhr.statusText || `Upload failed (HTTP ${xhr.status})`;
            try {
              const errData = JSON.parse(xhr.responseText);
              if (errData.message) errMsg = errData.message;
            } catch { /* ignore parse failures */ }

            const isClientError = xhr.status >= 400 && xhr.status < 500;
            if (attempt < 1 && !isClientError) {
              setTimeout(() => uploadOne(file, index, attempt + 1).then(resolve, reject), 1500);
            } else {
              reject(new Error(errMsg));
            }
          }
        });

        xhr.addEventListener("error", () => {
          if (attempt < 1) {
            setTimeout(() => uploadOne(file, index, attempt + 1).then(resolve, reject), 1500);
          } else {
            reject(new Error("Network error"));
          }
        });

        xhr.open("POST", apiUrl(`/api/vaults/${vaultId}/media`));
        const token = authHeaders(vaultId).Authorization;
        if (token) xhr.setRequestHeader("Authorization", token);
        Object.entries(getDeviceHeaders()).forEach(([key, value]) => {
          if (value) xhr.setRequestHeader(key, value);
        });
        xhr.send(formData);
      });

    const results = await Promise.all(files.map((file, idx) => uploadOne(file, idx)));
    const allMedia = results.flatMap((v) => v.media);
    const seen = new Set<string>();
    const mergedMedia = allMedia.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
    return { ...results[results.length - 1], media: mergedMedia };
  },

  // ------------------------------------------------------------- Upload v2

  async createUploadJobs(payload: {
    vaultId: string;
    batchId?: string | null;
    deviceId?: string | null;
    deviceName?: string | null;
    folderId?: string | null;
    files: UploadJobCreateInput[];
  }): Promise<UploadJob[]> {
    const data = await request<{ jobs: UploadJob[] }>("/api/uploads/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(payload.vaultId) },
      body: JSON.stringify(payload),
    });
    return data.jobs;
  },

  async listUploadJobs(
    vaultId: string,
    params: { status?: string; cursor?: string; limit?: number } = {},
  ): Promise<{ jobs: UploadJob[]; nextCursor: string | null }> {
    const query = new URLSearchParams({ vaultId });
    if (params.status) query.set("status", params.status);
    if (params.cursor) query.set("cursor", params.cursor);
    if (params.limit) query.set("limit", String(params.limit));
    return request(`/api/uploads/jobs?${query.toString()}`, {
      headers: authHeaders(vaultId),
    });
  },

  async getUploadJob(vaultId: string, jobId: string): Promise<UploadJob> {
    const data = await request<{ job: UploadJob }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}`,
      { headers: authHeaders(vaultId) },
    );
    return data.job;
  },

  async signUploadJob(vaultId: string, jobId: string): Promise<UploadJobSignature> {
    return request<UploadJobSignature & { success: boolean }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}/sign`,
      { method: "POST", headers: authHeaders(vaultId) },
    );
  },

  async reportUploadJobProgress(
    vaultId: string,
    jobId: string,
    payload: { uploadedChunks?: number[]; bytesUploaded?: number },
  ): Promise<UploadJob> {
    const data = await request<{ job: UploadJob }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}/progress`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
        body: JSON.stringify(payload),
      },
    );
    return data.job;
  },

  async completeUploadJob(vaultId: string, jobId: string): Promise<CompleteUploadJobResult> {
    return request<CompleteUploadJobResult & { success: boolean }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}/complete`,
      { method: "POST", headers: authHeaders(vaultId) },
    );
  },

  async failUploadJob(
    vaultId: string,
    jobId: string,
    payload: { code?: string; message?: string; retryable?: boolean },
  ): Promise<UploadJob> {
    const data = await request<{ job: UploadJob }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}/fail`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
        body: JSON.stringify(payload),
      },
    );
    return data.job;
  },

  async reassignUploadJob(vaultId: string, jobId: string): Promise<UploadJob> {
    const data = await request<{ job: UploadJob }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}/reassign`,
      { method: "POST", headers: authHeaders(vaultId) },
    );
    return data.job;
  },

  async cancelUploadJob(vaultId: string, jobId: string): Promise<UploadJob> {
    const data = await request<{ job: UploadJob }>(
      `/api/uploads/jobs/${encodeURIComponent(jobId)}`,
      { method: "DELETE", headers: authHeaders(vaultId) },
    );
    return data.job;
  },

  async reconcileUploadJobs(
    vaultId: string,
  ): Promise<{ checked: number; finalized: number; pending: number }> {
    return request(`/api/uploads/jobs/reconcile`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ vaultId }),
    });
  },

  // --------------------------------------------------------------- Archive

  async getArchiveSummary(vaultId: string): Promise<ArchiveSummary> {
    const data = await request<{ archive: ArchiveSummary }>("/api/archive/summary", {
      headers: authHeaders(vaultId),
    });
    return data.archive;
  },

  async getArchiveItems(
    vaultId: string,
    params: { page?: number; limit?: number; search?: string; type?: string } = {},
  ): Promise<Paginated<ArchivedMediaItem> & { grant: ArchiveGrant }> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.search) query.set("search", params.search);
    if (params.type) query.set("type", params.type);
    return request(`/api/archive/items?${query.toString()}`, {
      headers: authHeaders(vaultId),
    });
  },

  async getArchiveItemAccess(
    vaultId: string,
    archivedId: string,
    mode: "view" | "download" = "view",
  ): Promise<ArchiveAccess> {
    const data = await request<{ access: ArchiveAccess }>(
      `/api/archive/items/${encodeURIComponent(archivedId)}/access?mode=${mode}`,
      { headers: authHeaders(vaultId) },
    );
    return data.access;
  },

  async listArchiveGrants(vaultId: string): Promise<ArchiveGrant[]> {
    const data = await request<{ grants: ArchiveGrant[] }>("/api/archive/grants", {
      headers: authHeaders(vaultId),
    });
    return data.grants;
  },

  async createArchiveRequest(
    vaultId: string,
    payload: { scope?: { type: "all" | "selected"; archivedIds: string[] }; note?: string } = {},
  ): Promise<{ request: ArchiveRequest; existing?: boolean }> {
    return request("/api/archive/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async cancelArchiveRequest(vaultId: string, requestId: string): Promise<ArchiveRequest> {
    const data = await request<{ request: ArchiveRequest }>(
      `/api/archive/requests/${encodeURIComponent(requestId)}`,
      { method: "DELETE", headers: authHeaders(vaultId) },
    );
    return data.request;
  },

  // ----------------------------------------------------------- Folders

  async createFolder(vaultId: string, name: string, parentFolderId: string | null = null): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/folders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ name, parentFolderId }),
    });
    return data.vault;
  },

  async renameFolder(vaultId: string, folderId: string, name: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(
      `/api/vaults/${vaultId}/folders/${encodeURIComponent(folderId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
        body: JSON.stringify({ name }),
      },
    );
    return data.vault;
  },

  async moveFolder(
    vaultId: string,
    folderId: string,
    parentFolderId: string | null,
  ): Promise<Vault> {
    const data = await request<{ vault: Vault }>(
      `/api/vaults/${vaultId}/folders/${encodeURIComponent(folderId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
        body: JSON.stringify({ parentFolderId }),
      },
    );
    return data.vault;
  },

  async deleteFolder(vaultId: string, folderId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(
      `/api/vaults/${vaultId}/folders/${encodeURIComponent(folderId)}`,
      { method: "DELETE", headers: authHeaders(vaultId) },
    );
    return data.vault;
  },

  async moveMediaToFolder(
    vaultId: string,
    ids: string[],
    folderId: string | null,
  ): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media/folder`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ ids, folderId }),
    });
    return data.vault;
  },

  // ------------------------------------------------------------- Trash

  async getTrash(vaultId: string): Promise<{
    items: MediaItem[];
    count: number;
    retentionDays: number;
  }> {
    return request(`/api/vaults/${vaultId}/trash`, { headers: authHeaders(vaultId) });
  },

  async restoreTrash(vaultId: string, ids: string[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/trash/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ ids }),
    });
    return data.vault;
  },

  async deleteTrashNow(vaultId: string, ids: string[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/trash/delete-now`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ ids }),
    });
    return data.vault;
  },

  async clearTrash(vaultId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/trash`, {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  // --------------------------------------------------- Recovery + schedule

  async requestEmailRecovery(vaultId: string, email?: string): Promise<{ success: boolean; message: string }> {
    return request("/api/vaults/recovery/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vaultId, ...(email ? { email } : {}) }),
    });
  },

  async verifyEmailRecovery(
    vaultId: string,
    code: string,
    newPassword: string,
  ): Promise<BiometricSessionResult> {
    return request("/api/vaults/recovery/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vaultId, code, newPassword }),
    });
  },

  async setRecoveryEmail(vaultId: string, recoveryEmail: string | null): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/recovery-email`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ recoveryEmail: recoveryEmail ?? "" }),
    });
    return data.vault;
  },

  async updateDestructionSchedule(vaultId: string, scheduledFor: string | null): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/destruction-schedule`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ scheduledFor }),
    });
    return data.vault;
  },

  async toggleStar(vaultId: string, mediaId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media/${mediaId}/star`, {
      method: "PATCH",
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  async removeMedia(vaultId: string, ids: string[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ ids }),
    });
    return data.vault;
  },

  async clearAllMedia(vaultId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/all-media`, {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  async deleteVault(vaultId: string): Promise<void> {
    await request(`/api/vaults/${vaultId}`, { method: "DELETE", headers: authHeaders(vaultId) });
  },

  async updateShareSettings(
    vaultId: string,
    payload: { shareEnabled: boolean; shareConfig?: { type: "full" | "selected"; sharedIds: string[] } },
  ): Promise<{
    shareCode: string;
    shareEnabled: boolean;
    shareConfig: { type: "full" | "selected"; sharedIds: string[] };
  }> {
    return request(`/api/vaults/${vaultId}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async getSharedVault(shareCode: string): Promise<{ vault: Vault }> {
    return request(`/api/public/vault/${shareCode}`);
  },

  async beginBiometricRegistration(
    vaultId: string,
  ): Promise<{
    options: PublicKeyCredentialCreationOptionsJSON;
    recoveryCodes?: string[];
  }> {
    return request("/api/biometric/register/options", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ vaultId }),
    });
  },

  async finishBiometricRegistration(
    vaultId: string,
    response: RegistrationResponseJSON,
    deviceName?: string,
  ): Promise<{ success: boolean; vault: Vault }> {
    return request("/api/biometric/register/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ vaultId, response, deviceName }),
    });
  },

  async beginBiometricAuthentication(
    vaultId: string,
    pendingToken: string,
  ): Promise<{ options: PublicKeyCredentialRequestOptionsJSON }> {
    return request("/api/biometric/authenticate/options", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pendingToken}` },
      body: JSON.stringify({ vaultId }),
    });
  },

  async finishBiometricAuthentication(
    vaultId: string,
    pendingToken: string,
    response: AuthenticationResponseJSON,
  ): Promise<BiometricSessionResult> {
    return request("/api/biometric/authenticate/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pendingToken}` },
      body: JSON.stringify({ vaultId, response }),
    });
  },

  async recoverVaultWithCode(
    vaultId: string,
    pendingToken: string,
    recoveryCode: string,
  ): Promise<BiometricSessionResult & { remainingRecoveryCodes: number }> {
    return request("/api/biometric/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pendingToken}` },
      body: JSON.stringify({ vaultId, recoveryCode }),
    });
  },

  async getBiometricStatus(vaultId: string): Promise<{ biometric: BiometricStatus }> {
    return request("/api/biometric/status", { headers: authHeaders(vaultId) });
  },

  async deleteBiometricCredential(vaultId: string, credentialId: string): Promise<{ success: boolean; remaining: number }> {
    return request(`/api/biometric/credentials/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
  },

  async regenerateRecoveryCodes(vaultId: string): Promise<{ success: boolean; recoveryCodes: string[] }> {
    return request("/api/biometric/recovery-codes", {
      method: "POST",
      headers: authHeaders(vaultId),
    });
  },

  async disableBiometric(vaultId: string): Promise<{ success: boolean; vault: Vault }> {
    return request("/api/biometric", {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
  },
};
